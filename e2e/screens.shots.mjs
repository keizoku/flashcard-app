import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { devices, expect, test } from "@playwright/test";
import { closeDb, createCard, createDeck, createUser, db, loginAs, resetDb } from "./db.mjs";

// 画面設計書（docs/screens.md）に載せる写真を撮る。docs/images/screens/<画面の番号>.png に入れる。
// ふだんの画面のテストでは動かない（ファイルの名前が .spec.mjs ではない）。画面の見た目を変えたときに動かす:
//   docker compose run --rm e2e npm run screens
// テスト用の DB（flashcard_e2e）に見本のデータを作って撮る。開発用の DB（本人の学習データ）は使わない。
// リポジトリは公開しているので、ここに本物の人の名前・データ・ほかの人の動画の絵を入れない

const OUT = path.join(process.cwd(), "docs/images/screens");
const WIDTH = 760; // ふつうの画面は 640px までなので、余白が広くなりすぎない幅

// YouTube のプレーヤーの代わり（外につながず、灰色の枠に「動画」と出す）
const FAKE_YT_API = `
window.YT = {
  Player: function (el, opts) {
    this.seekTo = () => {};
    this.playVideo = () => {};
    this.destroy = () => {};
    const frame = document.createElement("iframe");
    frame.srcdoc = '<body style="margin:0;height:100vh;display:grid;place-items:center;background:#3a3f47;color:#fff;font:20px sans-serif">▶ 動画（YouTube のプレーヤー）</body>';
    el.replaceWith(frame);
    setTimeout(() => opts.events.onReady({ target: this }), 0);
  },
};
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
`;

async function prepare(context) {
  await context.route(/youtube\.com|ytimg\.com|youtube-nocookie\.com/, (route) =>
    route.fulfill({ contentType: "text/javascript", body: route.request().url().includes("iframe_api") ? FAKE_YT_API : "" })
  );
}

// full: ページの全体を撮る。false なら、見えている所だけ。maxHeight: 長い画面を、上からこの高さまでで切る
async function shot(page, name, { full = true, maxHeight = null } = {}) {
  await page.waitForLoadState("networkidle").catch(() => {});
  // 開発サーバーの印（Next.js の左下のボタン）と、入力の位置の点滅は写さない
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; } * { caret-color: transparent !important; }" });
  const clip = maxHeight ? { clip: { x: 0, y: 0, width: page.viewportSize().width, height: maxHeight } } : {};
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full, animations: "disabled", ...clip });
}

const TRANSCRIPT = [
  "0:00 Good morning, everyone. Today I want to show you my little kitchen.",
  "0:05 I was skeptical about this recipe at first.",
  "0:10 My sister said it was easy, so I had to try it.",
  "0:15 First, we need two eggs and some milk.",
  "0:20 Now we whisk everything until it looks smooth.",
  "0:26 It took me a week, but I finally figured it out.",
  "0:32 The kitchen smells so good right now.",
  "0:37 This is the crispy part that I love the most.",
  "0:43 You can eat it with your family or your friends.",
  "0:48 Thank you for watching, and see you next time.",
].join("\n");

const CARDS = [
  {
    front: "I was skeptical about this recipe at first.", at: 5, word: "skeptical", form: "skeptical", meaning: "疑っている、半信半疑の",
    ja: "最初は、このレシピに半信半疑だった。", jaForm: "半信半疑", review: { box: 4, count: 5, lapses: 0 },
    examples: [{ en: "She was skeptical about the plan.", ja: "彼女はその計画に半信半疑だった。" }],
    trivia: "「be skeptical about 〜」の形でよく使います。",
  },
  {
    front: "It took me a week, but I finally figured it out.", at: 26, word: "figure sth out", form: "figured it out", meaning: "（考えて）わかる、解決する",
    ja: "1週間かかったけれど、ついにわかった。", jaForm: "わかった", review: null,
    examples: [{ en: "We need to figure out a better way.", ja: "もっといい方法を考え出さないといけない。" }],
    trivia: "間に it などの短い語をはさんで使えます。",
  },
  {
    front: "Now we whisk everything until it looks smooth.", at: 20, word: "whisk", form: "whisk", meaning: "（泡立て器で）混ぜる",
    ja: "なめらかに見えるまで、全部を混ぜます。", jaForm: "混ぜます", review: { box: 0, count: 4, lapses: 3 },
    examples: [{ en: "Whisk the eggs in a bowl.", ja: "ボウルで卵を混ぜてください。" }], trivia: "泡立て器も whisk と言います。",
  },
  {
    front: "This is the crispy part that I love the most.", at: 37, word: "crispy", form: "crispy", meaning: "カリカリの",
    ja: "ここが、私のいちばん好きなカリカリのところです。", jaForm: "カリカリの", review: { box: 2, count: 3, lapses: 1 },
    examples: [{ en: "I like crispy bacon.", ja: "カリカリのベーコンが好きです。" }], trivia: "食べ物の、軽い歯ごたえをほめる言葉です。",
  },
];

async function addCards(deckId, cards, { explained = true } = {}) {
  const ids = [];
  for (const c of cards) {
    const id = await createCard(deckId, { front: c.front, word: c.word, review: c.review });
    await db().query(
      `UPDATE cards SET video_id = $2, start_seconds = $3, ai_translation = $4, ai_translation_form = $5, ai_meaning = $6,
              ai_examples = $7, ai_trivia = $8, ai_generated_at = now(), target_form = $9 WHERE id = $1`,
      [id, c.at == null ? null : "aaaaaaaaaaa", c.at ?? null, c.ja, c.jaForm, c.meaning, explained ? JSON.stringify(c.examples) : null, explained ? c.trivia : null, c.form]
    );
    await db().query("UPDATE card_targets SET form = $2, meaning = $3, translation_form = $4 WHERE card_id = $1", [id, c.form, c.meaning, c.jaForm]);
    ids.push(id);
  }
  return ids;
}

// タグの名前は、全ユーザーで共有する
async function addTags(deckId, names) {
  for (const name of names) {
    const { rows } = await db().query(
      "INSERT INTO tags (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id",
      [name]
    );
    await db().query("INSERT INTO deck_tags (deck_id, tag_id) VALUES ($1, $2)", [deckId, rows[0].id]);
  }
}

const STORY = [
  { text: "The old clock in the station stopped at noon.", translation: "駅の古い時計が、正午に止まった。", word: "noon", ja: "正午" },
  { text: "Nobody noticed, except a curious boy.", translation: "だれも気づかなかった。好奇心の強い男の子をのぞいて。", word: "curious", ja: "好奇心の強い" },
  { text: "He opened the dusty door behind the clock.", translation: "彼は、時計の後ろのほこりっぽいドアを開けた。", word: "dusty", ja: "ほこりっぽい" },
];

async function createStory(userId) {
  const { rows } = await db().query(
    "INSERT INTO decks (user_id, name, kind, sentences) VALUES ($1, '物語: The Station Clock', 'story', $2) RETURNING id",
    [userId, JSON.stringify(STORY.map(({ text, translation }) => ({ text, translation })))]
  );
  await addCards(rows[0].id, STORY.map((s) => ({
    front: s.text, word: s.word, form: s.word, meaning: s.ja, ja: s.translation, jaForm: s.ja, review: null,
    examples: [{ en: `(${s.word})`, ja: s.ja }], trivia: "物語で使った単語です。",
  })));
  return rows[0].id;
}

// 場面の絵の見本（その場で描いた絵）
async function drawScene(browser) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.setContent(`<body style="margin:0"><svg width="640" height="400" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="400" fill="#f3dfb8"/><rect y="310" width="640" height="90" fill="#b98b5e"/>
    <rect x="220" y="60" width="200" height="250" rx="14" fill="#8a5a3b"/><circle cx="320" cy="150" r="70" fill="#fffaf0" stroke="#5b3a25" stroke-width="8"/>
    <path d="M320 150V96M320 150V110" stroke="#222" stroke-width="7" stroke-linecap="round"/><rect x="285" y="240" width="70" height="70" fill="#5b3a25"/>
    <circle cx="500" cy="255" r="18" fill="#e8b98f"/><rect x="482" y="274" width="36" height="50" rx="10" fill="#3f6fa8"/></svg></body>`);
  const png = await page.screenshot();
  await page.close();
  return png;
}

// 1つでも失敗したら、そこで止める（続けると beforeAll がやり直され、撮った写真が消えるため）
test.describe.configure({ mode: "serial" });

let me;
let other;
let admin;
const id = {};

test.beforeAll(async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT)) if (f.endsWith(".png")) rmSync(path.join(OUT, f));
  await resetDb();
  me = await createUser("hanako");
  other = await createUser("sample-taro");
  admin = await createUser("admin");
  await db().query(
    "UPDATE users SET display_name = v.n, recovery_code_hash = 'x', onboarding_dismissed_at = now() FROM (VALUES ($1::int, 'はなこ'), ($2::int, 'たろう'), ($3::int, NULL)) AS v(id, n) WHERE users.id = v.id",
    [me.id, other.id, admin.id]
  );
  await db().query("INSERT INTO settings (user_id, level_key, vocab_size) VALUES ($1, 'eiken-2', 5000)", [me.id]);
  await db().query("INSERT INTO known_words (user_id, word) VALUES ($1, 'recipe'), ($1, 'smooth')", [me.id]);

  id.deck = await createDeck(me.id, { name: "小さな台所の朝ごはん", transcript: TRANSCRIPT, videoId: "aaaaaaaaaaa" });
  await addTags(id.deck, ["料理", "朝の動画"]);
  id.cards = await addCards(id.deck, CARDS);
  const walk = await createDeck(me.id, { name: "雨の日の町を歩く", videoId: "bbbbbbbbbbb" });
  await addTags(walk, ["散歩"]);
  await addCards(walk, [CARDS[0], CARDS[3]], { explained: false });
  id.story = await createStory(me.id);

  // 続けて学習した記録（14日分）と、覚えた数（月ごと）
  for (let d = 0; d < 14; d++) {
    for (let i = 0; i < 3 + ((d * 5) % 7); i++) {
      await db().query(
        "INSERT INTO review_logs (card_id, deck_id, remembered, prev_box, reviewed_at) VALUES ($1, $2, $3, 1, now() - make_interval(days => $4))",
        [id.cards[i % 4], id.deck, i % 4 !== 2, d]
      );
    }
    await db().query(
      "INSERT INTO study_time (user_id, deck_id, kind, seconds, recorded_at) VALUES ($1, $2, 'vocab', $3, now() - make_interval(days => $5)), ($1, $2, 'listening', $4, now() - make_interval(days => $5))",
      [me.id, id.deck, 240 + ((d * 97) % 400), 420 + ((d * 211) % 900), d]
    );
  }
  for (let m = 1; m < 8; m++) {
    for (let i = 0; i < 4 + ((m * 3) % 6); i++) {
      await db().query(
        "INSERT INTO review_logs (deck_id, remembered, prev_box, reviewed_at) VALUES ($1, true, 2, date_trunc('month', now()) - make_interval(months => $2::int) + interval '10 days')",
        [id.deck, m]
      );
    }
  }

  // ほかの人が公開した単語帳
  id.shared = await createDeck(other.id, { name: "はじめての料理えいご", transcript: TRANSCRIPT, videoId: "ccccccccccc" });
  await addTags(id.shared, ["料理"]);
  await addCards(id.shared, CARDS);
  await db().query("UPDATE decks SET published_at = now() WHERE id = $1", [id.shared]);
  const shared2 = await createStory(other.id);
  await db().query("UPDATE decks SET published_at = now() - interval '3 days' WHERE id = $1", [shared2]);

  // 機能の要望
  await db().query(
    `INSERT INTO feature_requests (user_id, category, kind, importance, situation, wish, devices) VALUES
       ($1, 'study', 'improve', 2, '電車で学習しているとき、声を出せなくて困る', '音を出さない出し方を選べるとうれしい', '{phone}'),
       (NULL, 'stats', 'new', 1, '1週間をふりかえるとき、まとめがなくて困る', '1週間のまとめが見られるとうれしい', '{pc}')`,
    [other.id]
  );

  id.scenePng = await drawScene(browser);
});
test.afterAll(closeDb);

// だれかでログインした画面を開く
async function open(browser, user, options = {}) {
  const context = await browser.newContext({ baseURL: "http://localhost:3200", locale: "ja-JP", timezoneId: "Asia/Tokyo", viewport: { width: WIDTH, height: 700 }, ...options });
  await prepare(context);
  if (user) await loginAs(context, user);
  return context.newPage();
}

test("ログインしていない人の画面", async ({ browser }) => {
  const page = await open(browser, null);
  for (const [name, url] of [["G-02", "/login"], ["G-03", "/signup"], ["G-04", "/forgot-password"], ["G-05", "/try"], ["G-22", "/requests"]]) {
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    await shot(page, name);
  }
  // 長い画面は、はじめの所だけ
  for (const [name, url] of [["G-21", "/releases"], ["G-23", "/terms"]]) {
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    await shot(page, name, { full: false });
  }
  const wide = await open(browser, null, { viewport: { width: 1280, height: 820 } });
  await wide.goto("/");
  await expect(wide.locator("h1")).toBeVisible();
  await shot(wide, "G-01", { full: false });
});

test("規約への同意・はじめの4ステップ・おためし", async ({ browser }) => {
  const fresh = await createUser("shinjin");
  await db().query("UPDATE users SET terms_version = NULL WHERE id = $1", [fresh.id]);
  const page = await open(browser, fresh);
  await page.goto("/agree");
  await expect(page.getByRole("button", { name: "同意して使う" })).toBeVisible();
  await shot(page, "G-06");
  await db().query("UPDATE users SET terms_version = 2 WHERE id = $1", [fresh.id]);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /はじめの4ステップ/ })).toBeVisible();
  await shot(page, "G-07-first");

  const guest = await open(browser, null);
  await guest.goto("/try");
  await guest.getByLabel(/すべて削除されることを確かめました/).check();
  await guest.getByLabel(/利用規約を読み、同意します/).check();
  await guest.getByRole("button", { name: "おためしを始める" }).click();
  await expect(guest.getByText("おためし中（あと")).toBeVisible();
  await guest.goto("/settings?tab=account");
  await expect(guest.getByRole("heading", { name: "おためしを終える" })).toBeVisible();
  await shot(guest, "G-19-guest");
});

test("単語帳とカード", async ({ browser }) => {
  const page = await open(browser, me);
  await page.goto("/");
  await expect(page.getByText("小さな台所の朝ごはん")).toBeVisible();
  await shot(page, "G-07");
  await page.goto("/decks/new");
  await shot(page, "G-08");

  await page.goto(`/decks/${id.deck}`);
  await expect(page.frameLocator("iframe").getByText("動画（YouTube")).toBeVisible();
  await page.locator("ul.cards summary").first().click();
  await shot(page, "G-09");

  await page.goto(`/decks/${id.story}`); // 初めて開いたときに、場面ができる
  await expect(page.locator(".scene").first()).toBeVisible();
  await db().query(
    "UPDATE story_scenes SET image = $2, image_type = 'image/png', image_source = 'upload', image_updated_at = now() WHERE deck_id = $1 AND position = 0",
    [id.story, id.scenePng]
  );
  await page.reload();
  await expect(page.locator(".scene img").first()).toBeVisible();
  await page.getByLabel("和訳を表示").check();
  await shot(page, "G-09-story");
  await page.getByRole("button", { name: "スライドで見る" }).click();
  await page.keyboard.press("ArrowRight");
  await page.getByRole("dialog").getByLabel("和訳を表示").check();
  await expect(page.locator(".slide-sentence")).toBeVisible();
  await shot(page, "G-09-slides", { full: false });

  // 候補の文は、学習中の語がない人で見せる（学習中の語が入った文は、候補に出ないため）
  const starter = await createUser("sakura");
  await db().query("INSERT INTO settings (user_id, level_key, vocab_size) VALUES ($1, 'eiken-2', 5000)", [starter.id]);
  const fresh = await createDeck(starter.id, { name: "小さな台所の朝ごはん", transcript: TRANSCRIPT, videoId: "aaaaaaaaaaa" });
  // 下に張り付く登録のボタンが候補に重ならないよう、画面を高くする
  const importPage = await open(browser, starter, { viewport: { width: WIDTH, height: 1750 } });
  await importPage.goto(`/decks/${fresh}/import`);
  await expect(importPage.locator("ul.candidates > li").first()).toBeVisible();
  await importPage.locator("ul.candidates input[type=checkbox]").first().check();
  await shot(importPage, "G-10");

  await page.goto(`/decks/${id.deck}/edit`);
  await shot(page, "G-11");
  await page.goto(`/cards/${id.cards[1]}/edit`);
  await shot(page, "G-12");
});

test("学習と物語", async ({ browser }) => {
  const page = await open(browser, me);
  await page.goto(`/decks/${id.deck}/study?all=1`);
  await expect(page.locator(".study-front")).toBeVisible();
  await shot(page, "G-13");
  await page.getByRole("button", { name: /答えを見る/ }).click();
  await shot(page, "G-13-answer");
  await page.reload();
  await page.getByLabel("出し方").selectOption("cloze");
  await expect(page.locator(".cloze-blank").first()).toBeVisible();
  await shot(page, "G-13-cloze");
  await page.getByLabel("出し方").selectOption("normal");

  await page.goto("/study/weak");
  await expect(page.locator(".study-front")).toBeVisible();
  await shot(page, "G-14");
  await page.goto("/stories/new");
  await shot(page, "G-15");
  await page.goto("/stories/new?mode=keyword");
  await shot(page, "G-15-keyword");
});

test("スマートフォン", async ({ browser }) => {
  const { defaultBrowserType, ...iphone } = devices["iPhone 13"];
  const page = await open(browser, me, { ...iphone, deviceScaleFactor: 2 });
  await page.goto("/");
  await expect(page.getByText("小さな台所の朝ごはん")).toBeVisible();
  await shot(page, "G-07-phone", { full: false });
  await page.goto(`/decks/${id.deck}/study?all=1`);
  await expect(page.locator(".study-front")).toBeVisible();
  await shot(page, "G-13-phone", { full: false });
});

test("みんなの単語帳・統計・設定・許可", async ({ browser }) => {
  const page = await open(browser, me);
  for (const [name, url] of [
    ["G-16", "/shared"],
    ["G-17", `/shared/${id.shared}`],
    ["G-18", "/stats"],
    ["G-19", "/settings"],
    ["G-19-account", "/settings?tab=account"],
    ["G-19-ai", "/settings?tab=ai"],
  ]) {
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    await shot(page, name);
  }

  const clientId = "https://claude.ai/oauth/sample-client";
  const callback = "https://claude.ai/api/mcp/auth_callback";
  await db().query("INSERT INTO oauth_clients (client_id, name, redirect_uris) VALUES ($1, 'Claude', $2)", [clientId, [callback]]);
  await page.goto(`/oauth/authorize?${new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: callback, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update("v".repeat(50)).digest("base64url"),
    resource: "http://localhost:3200/api/mcp", state: "sample",
  })}`);
  await expect(page.getByRole("button", { name: "許可してつなぐ" })).toBeVisible();
  await shot(page, "G-20");
});

test("管理者の画面", async ({ browser }) => {
  // 見本に要らない人（おためし・新しい人）は消しておく
  await db().query("DELETE FROM users WHERE id <> ALL($1::int[])", [[me.id, other.id, admin.id]]);
  const page = await open(browser, admin, { viewport: { width: 1040, height: 700 } });
  for (const [name, url] of [["G-24", "/admin"], ["G-25", "/admin/requests"], ["G-26", `/admin/users/${me.id}`]]) {
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    // 利用者の「動き」は長いので、はじめの所だけ
    await shot(page, name, name === "G-26" ? { maxHeight: 1400 } : {});
  }
});
