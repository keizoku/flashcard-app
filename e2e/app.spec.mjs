import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { closeDb, createCard, createDeck, createUser, db, loginAs, PASSWORD, resetDb } from "./db.mjs";

// 画面のテスト（E2E）。本物のブラウザ（Chromium）でアプリを操作し、各手順のスクリーンショットを残す。
// スクリーンショットはテスト結果に添付され、テスト結果レポート（tools/report）に入る。
// 実行: docker compose run --rm e2e（詳しくは docs/testing.md）

// 手順のスクリーンショットを撮って、テスト結果に添付する
// iPhone の大きさ（タッチ）のテストでは、画面に見えている所だけを撮る
// （ページ全体を撮ると、撮る間だけ画面の高さが変わり、タッチの端末向けの見た目がくずれるため）
async function shot(page, testInfo, step) {
  await page.waitForLoadState("networkidle").catch(() => {});
  // 開発サーバーの印（Next.js の左下のボタン）は写さない
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }).catch(() => {});
  const touch = await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches);
  await testInfo.attach(step, { body: await page.screenshot({ fullPage: !touch }), contentType: "image/png" });
}

let me;
let other;
test.beforeEach(async () => {
  await resetDb();
  me = await createUser("me");
  other = await createUser("other");
});
test.afterAll(closeDb);

test("UI-01 ログインしていないと、ログイン画面へ。ログインすると元の画面に戻り、ヘッダーが変わる。ログアウトできる", async ({ page }, testInfo) => {
  await page.goto("/stats");
  await expect(page).toHaveURL(/\/login\?next=%2Fstats/);
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "ログイン" })).toBeVisible();
  await expect(header.getByRole("link", { name: "新規登録" })).toBeVisible();
  await shot(page, testInfo, "1. ログインしていないので、ログイン画面に移った");

  await page.getByLabel("ID", { exact: true }).fill("me");
  await page.locator('input[name="password"]').fill(PASSWORD);
  await shot(page, testInfo, "2. ID とパスワードを入れた");
  await page.getByRole("button", { name: "ログイン", exact: true }).click();

  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.getByRole("heading", { name: "統計" })).toBeVisible();
  await expect(header.getByRole("link", { name: "設定", exact: true })).toBeVisible();
  await expect(header.getByText("me", { exact: true })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "ログアウト" })).toBeVisible();
  await shot(page, testInfo, "3. 元の画面（統計）に戻り、ヘッダーに「設定」とログアウトが出た。ログインの ID は出ない");

  await header.getByRole("button", { name: "ログアウト" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/stats");
  await expect(page).toHaveURL(/\/login\?next=%2Fstats/);
  await shot(page, testInfo, "4. ログアウトしたので、統計を開くとログイン画面になる");
});

test("UI-02 他人の単語帳の URL を開いても、中身は出ず 404 になる", async ({ page, context }, testInfo) => {
  const othersDeck = await createDeck(other.id, { name: "他人の秘密の単語帳" });
  await createCard(othersDeck, { front: "This is someone else's card." });
  await loginAs(context, me);

  const res = await page.goto(`/decks/${othersDeck}`);
  expect(res.status()).toBe(404);
  await expect(page.getByText("他人の秘密の単語帳")).toHaveCount(0);
  await expect(page.getByText("someone else's card")).toHaveCount(0);
  await shot(page, testInfo, "1. 他人の単語帳を開くと 404");

  const study = await page.goto(`/decks/${othersDeck}/study`);
  expect(study.status()).toBe(404);
  await shot(page, testInfo, "2. 他人の単語帳の学習画面も 404");
});

test("UI-03 学習画面をキーボードで進める（→ で答え、→ で覚えている、1 で覚えていない）。結果が DB に残る", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "キーボードの単語帳" });
  await createCard(deck, { front: "I was skeptical at first.", back: "最初は疑っていた", word: "skeptical" });
  await loginAs(context, me);

  await page.goto(`/decks/${deck}/study`);
  await expect(page.getByText("残り 1 枚")).toBeVisible();
  await expect(page.getByText("I was skeptical at first.")).toBeVisible();
  await shot(page, testInfo, "1. 表の面（例文）が出ている");

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".study-remembered")).toBeVisible();
  await expect(page.getByText("最初は疑っていた")).toBeVisible();
  await shot(page, testInfo, "2. → を押すと、答え（裏の面）が出る");

  await page.keyboard.press("1");
  await expect(page.getByText(/やり直し 1 枚/)).toBeVisible();
  await shot(page, testInfo, "3. 1（覚えていない）を押すと、やり直しに回る");

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/1 枚を学習しました/)).toBeVisible();
  await expect(page.getByText(/覚えている 1 回 \/ 覚えていない 1 回/)).toBeVisible();
  await shot(page, testInfo, "4. やり直しで → → （覚えている）を押すと、終わりの表示になる");

  // 答えは画面の裏で保存されるので、保存されるまで待って確かめる
  await expect
    .poll(async () => {
      const { rows } = await db().query("SELECT remembered FROM review_logs WHERE deck_id = $1 ORDER BY id", [deck]);
      return rows.map((r) => r.remembered);
    })
    .toEqual([false, true]);
});

test("UI-35 学習したあと、ブラウザの「戻る」で一覧に戻っても、今日の枚数が新しくなっている（前に表示した画面のまま残らない）", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "戻る単語帳" });
  await createCard(deck, { front: "I was skeptical at first.", word: "skeptical" });
  await createCard(deck, { front: "We figured it out.", word: "figure out" });
  await loginAs(context, me);

  await page.goto("/");
  await expect(page.locator(".deck-due")).toHaveText(/今日 2 枚/);
  await shot(page, testInfo, "1. 一覧に「今日 2 枚」");
  await page.getByRole("link", { name: "戻る単語帳" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/decks/${deck}$`));
  // リンクで進む（アプリの中の移動。「戻る」で前に表示した画面が使われる）
  await page.locator(".study-link").click();
  await expect(page.getByText("残り 2 枚")).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
  }
  await expect(page.getByText(/2 枚を学習しました/)).toBeVisible();
  // 答えは画面の裏で保存されるので、保存されるまで待つ
  await expect
    .poll(async () => (await db().query("SELECT COUNT(*)::int AS n FROM review_logs WHERE deck_id = $1", [deck])).rows[0].n)
    .toBe(2);

  await page.goBack(); // 単語帳の画面
  await page.goBack(); // 一覧
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("戻る単語帳")).toBeVisible();
  await expect(page.locator(".deck-due")).toHaveCount(0);
  await shot(page, testInfo, "2. 学習して「戻る」で一覧に戻ると、今日の枚数が消えている");
});

test("UI-36 学習で答えた直後に「← 単語帳」を押しても、答えを保存し終わってから移るので、単語帳の画面・一覧で今日の枚数が減っている", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "急ぐ単語帳" });
  await createCard(deck, { front: "I was skeptical at first.", word: "skeptical" });
  await createCard(deck, { front: "We figured it out.", word: "figure out" });
  await loginAs(context, me);
  // 本番のように、答えの保存（Server Action）に時間がかかるようにする
  await page.route(`**/decks/${deck}/study*`, async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });

  await page.goto(`/decks/${deck}`);
  await page.locator(`main a[href="/decks/${deck}/study"]`).first().click();
  await expect(page.getByText("残り 2 枚")).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
  }
  await expect(page.getByText(/2 枚を学習しました/)).toBeVisible();
  // 保存が終わるのを待たずに、すぐ「← 急ぐ単語帳」を押す
  await page.locator(".back-link a").click();
  await expect(page).toHaveURL(new RegExp(`/decks/${deck}$`));
  await expect(page.locator(`main a[href="/decks/${deck}/study"]`).first()).toHaveText("学習する（今日の分は終わり）");
  await shot(page, testInfo, "1. 答えた直後に単語帳へ戻っても、今日の分は終わりになっている");

  await page.getByRole("link", { name: "← 単語帳の一覧" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("急ぐ単語帳")).toBeVisible();
  await expect(page.locator(".deck-due")).toHaveCount(0);
  await shot(page, testInfo, "2. 一覧でも、今日の枚数が消えている");
});

const TRANSCRIPT = "0:00 I think this is a very good day for us.\n0:05 I was skeptical about the whole plan at first.";

test("UI-04 字幕の取り込み: 保存した字幕から i+1 の文を探し、選んでカードに登録する", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "取り込みの単語帳", transcript: TRANSCRIPT });
  await loginAs(context, me);

  await page.goto(`/decks/${deck}/import`);
  const candidate = page.locator("ul.candidates > li").filter({ hasText: "skeptical" });
  await expect(candidate).toBeVisible();
  await expect(page.getByRole("tab", { name: /i\+1/ })).toHaveAttribute("aria-selected", "true");
  await shot(page, testInfo, "1. 保存した字幕を自動で解析し、i+1（知らない語が1つ）の文が出た");

  await candidate.locator('input[type="checkbox"]').check();
  const registerButton = page.getByRole("button", { name: "選んだ 1 文をカードに登録" });
  await expect(registerButton).toBeVisible();
  await shot(page, testInfo, "2. 文を選ぶと、登録のボタンが出る");

  await registerButton.click();
  await expect(page).toHaveURL(new RegExp(`/decks/${deck}$`));
  await expect(page.getByText("I was skeptical about the whole plan at first.")).toBeVisible();
  await shot(page, testInfo, "3. 登録すると、単語帳の画面にカードが並ぶ");

  const { rows } = await db().query(
    "SELECT c.front, t.word FROM cards c JOIN card_targets t ON t.card_id = c.id WHERE c.deck_id = $1",
    [deck]
  );
  expect(rows).toEqual([{ front: "I was skeptical about the whole plan at first.", word: "skeptical" }]);
});

test("UI-05 統計画面: 覚え具合の数と割合が、カードの状態どおりに出る。他人のカードは数えない", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "統計の単語帳" });
  await createCard(deck, { front: "Learned one.", word: "learned", review: { box: 3, count: 3 } });
  await createCard(deck, { front: "Learning one.", word: "learning", review: { box: 1, count: 1 } });
  await createCard(deck, { front: "Forgot one.", word: "forgot", review: { box: 0, count: 2, lapses: 1 } });
  await createCard(deck, { front: "New one.", word: "new" });
  const othersDeck = await createDeck(other.id, { name: "他人の単語帳" });
  await createCard(othersDeck, { front: "Others.", review: { box: 3, count: 3 } });
  await loginAs(context, me);

  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "覚え具合（全 4 枚）" })).toBeVisible();
  const tiles = page.locator(".stat-tile");
  for (const [label, value] of [["覚えた", "1"], ["覚え中", "1"], ["覚えていない", "1"], ["未学習", "1"]]) {
    const tile = tiles.filter({ has: page.locator(".stat-label", { hasText: new RegExp(`^${label}$`) }) });
    await expect(tile.locator(".stat-value")).toHaveText(value);
    await expect(tile.locator(".stat-sub")).toHaveText("25%");
  }
  await expect(page.getByText("他人の単語帳")).toHaveCount(0);
  await shot(page, testInfo, "1. 覚えた・覚え中・覚えていない・未学習が 1 枚ずつ（25%）。他人の単語帳は出ない");
});

test("UI-06 トップ画面: 単語帳ごとに、今日のカードの数と動画の理解度が出る", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "理解度の単語帳", transcript: TRANSCRIPT });
  await createCard(deck, { front: "Due today.", word: "due" });
  await createCard(deck, { front: "Tomorrow.", word: "tomorrow", review: { box: 1, count: 1 } });
  await loginAs(context, me);

  await page.goto("/");
  const item = page.locator("li").filter({ hasText: "理解度の単語帳" });
  await expect(item.getByText(/今日 1 枚/)).toBeVisible();
  await expect(item.getByText(/2 枚/)).toBeVisible();
  await expect(item.getByText("理解度 50%")).toBeVisible();
  await shot(page, testInfo, "1. 今日のカード 1 枚（全 2 枚）、理解度 50%（2文のうち1文がわかる）");
});

test("UI-07 単語帳の共有: 表示名を決めて公開すると、ほかの人がみんなの単語帳から取り込める", async ({ page, context, browser }, testInfo) => {
  const deck = await createDeck(me.id, { name: "共有する単語帳" });
  await createCard(deck, { front: "I was skeptical at first.", back: "最初は疑っていた", word: "skeptical" });
  await createCard(deck, { front: "We figured it out.", word: "figure out" });
  await loginAs(context, me);

  await page.goto("/settings?tab=account");
  await page.getByLabel("表示名").fill("はなこ");
  await page.getByRole("button", { name: "表示名を保存" }).click();
  await expect(page.getByText("表示名を「はなこ」にしました。")).toBeVisible();
  await shot(page, testInfo, "1. 設定の画面で、表示名を決める");

  await page.goto(`/decks/${deck}/edit`);
  await page.getByRole("button", { name: "この単語帳を公開する" }).click();
  await expect(page.getByRole("button", { name: "公開をやめる" })).toBeVisible();
  await expect(page.locator(".publish-panel")).toContainText("作った人: はなこ");
  await shot(page, testInfo, "2. 単語帳の編集の画面で公開する");

  // ほかのユーザーとしてログインした、別のブラウザ
  const otherContext = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo", viewport: { width: 1100, height: 800 } });
  const otherPage = await otherContext.newPage();
  await loginAs(otherContext, other);
  await otherPage.goto("/");
  await otherPage.locator("header").getByRole("link", { name: "みんなの単語帳" }).click();
  await expect(otherPage).toHaveURL(/\/shared$/);
  const item = otherPage.locator(".shared-decks li").filter({ hasText: "共有する単語帳" });
  await expect(item).toContainText("はなこ");
  await expect(item).toContainText("2 枚");
  await expect(otherPage.getByText("me", { exact: true })).toHaveCount(0);
  await shot(otherPage, testInfo, "3. ほかの人の「みんなの単語帳」に出る（表示名だけで、ログインの ID は出ない）");

  await item.getByRole("link").click();
  await expect(otherPage.getByText("I was skeptical at first.")).toBeVisible();
  await shot(otherPage, testInfo, "4. 開くと、カードの中身が見られる");

  await otherPage.getByRole("button", { name: "自分の単語帳に取り込む（2 枚）" }).click();
  await expect(otherPage.getByText("みんなの単語帳から取り込みました")).toBeVisible();
  await expect(otherPage.getByRole("heading", { name: "共有する単語帳" })).toBeVisible();
  await expect(otherPage.getByText("We figured it out.")).toBeVisible();
  await shot(otherPage, testInfo, "5. 取り込むと、自分の単語帳になる");

  await otherPage.goto("/shared");
  await expect(otherPage.locator(".shared-decks li").filter({ hasText: "共有する単語帳" })).toContainText("取り込みずみ");
  await shot(otherPage, testInfo, "6. 一覧に「取り込みずみ」と出る");
  await otherContext.close();

  const { rows } = await db().query(
    "SELECT d.user_id, d.source_deck_id, COUNT(c.id)::int AS cards FROM decks d JOIN cards c ON c.deck_id = d.id WHERE d.user_id = $1 GROUP BY d.id",
    [other.id]
  );
  expect(rows).toEqual([{ user_id: other.id, source_deck_id: deck, cards: 2 }]);
});

test("UI-08 ホームページ: ログインしていない人がトップを開くと、イマージョン学習のための単語帳としての紹介が出る。見本のカードをさわれて、新しくなったことからリリースノートへ、登録へ進める", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("英語の動画に");
  await expect(page.getByText("イマージョン学習のための単語帳")).toBeVisible();
  await expect(page.getByText("私の単語帳")).toHaveCount(0);
  await shot(page, testInfo, "1. ログインしていないと、トップにホームページが出る（全体）");

  const demo = page.locator(".lp-demo");
  await demo.getByRole("button", { name: "答えを見る" }).click();
  await expect(demo).toContainText("最初は、その計画に懐疑的だった。");
  await demo.screenshot().then((body) => testInfo.attach("2. 見本のカードで「答えを見る」を押すと、和訳と意味が出る", { body, contentType: "image/png" }));
  await demo.getByRole("button", { name: "覚えている" }).click();
  await demo.getByRole("button", { name: "答えを見る" }).click();
  await demo.getByRole("button", { name: "覚えていない" }).click();
  await demo.getByRole("button", { name: "答えを見る" }).click();
  await demo.getByRole("button", { name: "覚えている" }).click();
  await expect(demo).toContainText("3 枚を学習しました");
  await expect(demo).toContainText("覚えている 2 / 覚えていない 1");
  await demo.screenshot().then((body) => testInfo.attach("3. 3 枚に答えると、終わりの表示になる", { body, contentType: "image/png" }));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await testInfo.attach("4. スマートフォンの幅（はじめの画面）", { body: await page.screenshot(), contentType: "image/png" });
  await page.setViewportSize({ width: 1100, height: 800 });

  await page.locator(".lp-news").scrollIntoViewIfNeeded();
  await expect(page.locator(".lp-news li")).toHaveCount(3);
  await testInfo.attach("5. 新しくなったこと（新しい3つを短く）", { body: await page.locator(".lp-news").screenshot(), contentType: "image/png" });
  await page.getByRole("link", { name: "すべてのお知らせを見る →" }).click();
  await expect(page).toHaveURL(/\/releases$/);
  await expect(page.getByRole("heading", { level: 1, name: "新しくなったこと" })).toBeVisible();
  expect(await page.locator(".release").count()).toBeGreaterThan(3);
  await shot(page, testInfo, "6. リリースノートの画面。ログインしていなくても見られ、全部のお知らせをくわしく出す");

  await page.goto("/");
  await page.locator(".lp-hero").getByRole("link", { name: "無料で始める" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await shot(page, testInfo, "7. 「無料で始める」で、新規登録の画面へ");
});

test("UI-09 ログインしているときのトップは、今までどおり単語帳の一覧", async ({ page, context }, testInfo) => {
  await createDeck(me.id, { name: "わたしの単語帳" });
  await loginAs(context, me);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "単語帳" })).toBeVisible();
  await expect(page.getByText("わたしの単語帳")).toBeVisible();
  await expect(page.locator(".lp")).toHaveCount(0);
  await shot(page, testInfo, "1. ログインしていると、単語帳の一覧が出る");
});

test("UI-11 設定（レベル）: 選んだレベルを保存すると、保存したあとも選んだレベルが出ている。開き直しても同じ。前のアカウントの画面は設定へ転送する", async ({ page, context }, testInfo) => {
  await loginAs(context, me);
  await page.goto("/settings");
  const level = page.getByLabel("あなたのレベル");
  await level.selectOption("eiken-p1");
  await shot(page, testInfo, "1. 英検準1級を選んだ");
  await page.getByRole("button", { name: "レベルを保存" }).click();

  await expect(page.getByRole("status")).toHaveText("保存しました");
  await expect(level).toHaveValue("eiken-p1");
  await expect(page.locator("main")).toContainText("いまの設定: 英検準1級");
  await shot(page, testInfo, "2. 保存したあとも、英検準1級のまま");

  await page.reload();
  await expect(level).toHaveValue("eiken-p1");
  await shot(page, testInfo, "3. 開き直しても英検準1級");

  // 語彙数を直接指定したときも、保存したあとに入れた数が残る
  await level.selectOption("custom");
  await page.getByLabel("知っている単語の数").fill("6400");
  await page.getByRole("button", { name: "レベルを保存" }).click();
  await expect(page.getByRole("status")).toHaveText("保存しました");
  await expect(level).toHaveValue("custom");
  await expect(page.getByLabel("知っている単語の数")).toHaveValue("6400");
  await expect(page.locator("main")).toContainText("上位 6,400 語");
  await shot(page, testInfo, "4. 語彙数を直接指定して保存しても、入れた数のまま");

  // 前のアカウントの画面（/account）は、設定の「アカウント」のタブへ転送する
  await page.goto("/account");
  await expect(page).toHaveURL(/\/settings\?tab=account$/);
  const tabs = page.getByRole("navigation", { name: "設定の種類" });
  await expect(tabs.getByRole("link", { name: "アカウント" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("表示名")).toBeVisible();
  await expect(page.getByLabel("あなたのレベル")).toHaveCount(0); // ほかのタブの中身は出さない
  await shot(page, testInfo, "5. 前のアカウントの画面を開くと、設定の「アカウント」のタブに移る");

  // タブを押すと切り替わる
  await tabs.getByRole("link", { name: "AI とつなぐ" }).click();
  await expect(page).toHaveURL(/\/settings\?tab=ai$/);
  await expect(page.getByRole("button", { name: "API の鍵を作る" })).toBeVisible();
  await expect(page.getByLabel("表示名")).toHaveCount(0);
  await tabs.getByRole("link", { name: "学習" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByLabel("あなたのレベル")).toHaveValue("custom");
  await shot(page, testInfo, "6. タブを押すと、AI とつなぐ・学習に切り替わる");
});

test("UI-12 単語帳の一覧: 覚えた単語で作った物語の単語帳は、淡い色と「物語」の印で、ほかの単語帳と区別できる", async ({ page, context }, testInfo) => {
  await createDeck(me.id, { name: "動画の単語帳" });
  await createDeck(me.id, { name: "森の物語", kind: "story" });
  await loginAs(context, me);
  await page.goto("/");

  const storyRow = page.locator(".decks li", { hasText: "森の物語" });
  const videoRow = page.locator(".decks li", { hasText: "動画の単語帳" });
  await expect(storyRow.getByText("物語", { exact: true })).toBeVisible();
  await expect(videoRow.getByText("物語", { exact: true })).toHaveCount(0);
  const bg = (row) => row.locator("a").evaluate((a) => getComputedStyle(a).backgroundColor);
  expect(await bg(storyRow)).not.toBe(await bg(videoRow));
  await shot(page, testInfo, "1. 物語の単語帳だけ、淡い色と「物語」の印が付いている");
});

// 勉強時間の合計（秒）。送られてくるまで少し待つことがあるので、expect.poll で使う
const studySeconds = async (userId, kind) =>
  (await db().query("SELECT COALESCE(SUM(seconds), 0)::int AS s FROM study_time WHERE user_id = $1 AND kind = $2", [userId, kind]))
    .rows[0].s;

test("UI-13 勉強時間（単語）: 記憶テストの画面で操作していた時間が記録される。2分を超えて何もしない分は数えない", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "時間の単語帳" });
  await createCard(deck, { front: "I like to walk in the park.", word: "walk" });
  await loginAs(context, me);
  await page.clock.install({ time: new Date("2026-11-20T03:00:00Z") });
  await page.goto(`/decks/${deck}/study`);
  await expect(page.locator(".study-card")).toBeVisible();

  const touch = () => page.locator(".study-progress").click();
  await page.clock.runFor(20_000);
  await touch(); // 20秒
  await page.clock.runFor(20_000);
  await touch(); // 40秒
  await page.clock.runFor(300_000); // 5分何もしない → 2分（120秒）だけ数える
  await touch(); // 160秒
  await page.clock.runFor(10_000); // 170秒
  await shot(page, testInfo, "1. 記憶テストの画面で、操作しながら学習した");
  await page.goto("/stats");

  await expect.poll(() => studySeconds(me.id, "vocab")).toBeGreaterThanOrEqual(169);
  expect(await studySeconds(me.id, "vocab")).toBeLessThanOrEqual(171);
  expect(await studySeconds(me.id, "listening")).toBe(0);
  expect(await studySeconds(other.id, "vocab")).toBe(0);
  await expect(page.locator(".stat-tile", { hasText: "今日の単語" })).toContainText("2分");
  await shot(page, testInfo, "2. 統計の画面の「今日の単語」に出た（5分何もしなかった分は2分までしか数えない）");
});

// YouTube の IFrame Player API の偽物。再生・一時停止を、テストから起こせる
const FAKE_YT_API = `
window.YT = {
  Player: function (el, opts) {
    const self = this;
    window.__yt = { opts, seeks: [], setState: (s) => opts.events.onStateChange({ data: s, target: self }) };
    this.seekTo = (t) => window.__yt.seeks.push(t);
    this.playVideo = () => window.__yt.setState(1);
    this.destroy = () => {};
    const frame = document.createElement("iframe");
    el.replaceWith(frame);
    setTimeout(() => opts.events.onReady({ target: self }), 0);
  },
};
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
`;

test("UI-14 勉強時間（リスニング）: 単語帳の画面の動画を再生していた時間が記録される。カードの「動画のこの場面」はその時刻から再生する", async ({ page, context }, testInfo) => {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "text/javascript", body: FAKE_YT_API })
  );
  const deck = await createDeck(me.id, { name: "動画の単語帳", videoId: "aaaaaaaaaaa" });
  const card = await createCard(deck, { front: "I like to walk in the park.", word: "walk" });
  await db().query("UPDATE cards SET video_id = 'aaaaaaaaaaa', start_seconds = 42 WHERE id = $1", [card]);
  await loginAs(context, me);
  await page.clock.install({ time: new Date("2026-11-20T03:00:00Z") });
  await page.goto(`/decks/${deck}`);
  await expect(page.locator(".deck-video iframe")).toBeAttached();
  await expect(page.locator(".deck-video")).toContainText("リスニングの時間として記録します");

  await page.locator(".cards summary").first().click();
  await page.getByRole("link", { name: /動画のこの場面/ }).click();
  expect(await page.evaluate(() => window.__yt.seeks)).toEqual([42]);
  await expect(page).toHaveURL(new RegExp(`/decks/${deck}$`)); // 別のタブ・画面には移らない
  await page.clock.runFor(45_000); // 45秒再生
  await page.evaluate(() => window.__yt.setState(2)); // 一時停止
  await page.clock.runFor(60_000); // 止めている間は数えない
  await shot(page, testInfo, "1. 単語帳の画面で、カードの場面から動画を再生した");
  await page.goto("/stats");

  await expect.poll(() => studySeconds(me.id, "listening")).toBeGreaterThanOrEqual(44);
  expect(await studySeconds(me.id, "listening")).toBeLessThanOrEqual(46);
  const { rows } = await db().query("SELECT DISTINCT deck_id FROM study_time WHERE user_id = $1 AND kind = 'listening'", [me.id]);
  expect(rows).toEqual([{ deck_id: deck }]);
});

test("UI-15 勉強時間を手で足す: 統計の画面で足すと今日の時間に出る。取り消すと戻る", async ({ page, context }, testInfo) => {
  await loginAs(context, me);
  await page.goto("/stats");
  const tile = page.locator(".stat-tile", { hasText: "今日のリスニング" });
  await expect(tile).toContainText("0分");

  await page.getByLabel("種類").selectOption("listening");
  await page.getByLabel("時間（分）").fill("25");
  await page.getByRole("button", { name: "今日に足す" }).click();
  await expect(tile).toContainText("25分");
  await expect(page.locator(".manual-time-list")).toContainText("リスニング 25分");
  await shot(page, testInfo, "1. リスニング 25分を足した");

  await page.getByRole("button", { name: /を取り消す/ }).click();
  await expect(tile).toContainText("0分");
  await expect(page.locator(".manual-time-list")).toHaveCount(0);
  await shot(page, testInfo, "2. 取り消すと 0分に戻った");
});

// 読み上げ（Web Speech API）の偽物。読み上げた文と、止めた回数を残す
const FAKE_SPEECH = `
window.__spoken = [];
window.__speaking = false;
window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
Object.defineProperty(window, "speechSynthesis", {
  value: {
    speak(u) { window.__spoken.push(u.text); window.__speaking = true; },
    cancel() { window.__speaking = false; },
    getVoices() { return []; },
    addEventListener() {},
    removeEventListener() {},
  },
});
`;

test("UI-16 記憶テスト: カードが出たら（答えを考える表の面で）英文を自動で読み上げる。→ でめくると読み上げを止める。答えの面では読み上げない。設定で止められる", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "読み上げの単語帳" });
  await createCard(deck, { front: "I like to walk in the park.", word: "walk" });
  await createCard(deck, { front: "The weather is very good today.", word: "weather" });
  await loginAs(context, me);
  await page.addInitScript(FAKE_SPEECH);
  await page.goto(`/decks/${deck}/study`);
  const spoken = () => page.evaluate(() => window.__spoken);
  await expect(page.locator(".study-front")).toHaveText("I like to walk in the park.");
  await expect.poll(spoken).toEqual(["I like to walk in the park."]); // 初めの設定で読み上げる
  expect(await page.evaluate(() => window.__speaking)).toBe(true);
  await shot(page, testInfo, "1. カードが出ると、英文を読み上げた");

  await page.keyboard.press("ArrowRight"); // わかった → めくる
  await expect(page.locator(".study-back")).toBeVisible();
  expect(await page.evaluate(() => window.__speaking)).toBe(false); // 止めた
  await page.waitForTimeout(300);
  expect(await spoken()).toEqual(["I like to walk in the park."]); // 答えの面では読み上げない

  await page.keyboard.press("ArrowRight"); // 覚えている → 次のカード
  await expect(page.locator(".study-front")).toHaveText("The weather is very good today.");
  await expect.poll(spoken).toEqual(["I like to walk in the park.", "The weather is very good today."]);

  // 設定で「カードが出たら読み上げる」を外すと、読み上げない
  await page.addInitScript(() => localStorage.setItem("flashcard-speech", JSON.stringify({ autoReadFront: false })));
  await page.goto(`/decks/${deck}/study`);
  await expect(page.locator(".study-front")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await spoken()).toEqual([]);
});

// Chrome と同じ癖を持つ読み上げの偽物: 読み上げ中に止めた直後（同じ処理の中）に読み上げると、その読み上げは消える
const FAKE_SPEECH_CHROME = `
window.__spoken = [];
let speaking = false;
let justCancelled = false;
window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
Object.defineProperty(window, "speechSynthesis", {
  value: {
    get speaking() { return speaking; },
    get pending() { return false; },
    get paused() { return false; },
    speak(u) {
      if (justCancelled) return; // 消える
      window.__spoken.push(u.text);
      speaking = true;
    },
    cancel() {
      if (speaking) {
        justCancelled = true;
        setTimeout(() => { justCancelled = false; }, 0);
      }
      speaking = false;
    },
    resume() {},
    getVoices() { return []; },
    addEventListener() {},
    removeEventListener() {},
  },
});
`;

test("UI-17 記憶テスト: 次のカードが出ると必ず読み上げる（読み上げ中に前のカードに戻っても・同じカードがもう一度出ても）", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "読み上げの単語帳" });
  await createCard(deck, { front: "I like to walk in the park.", word: "walk" });
  await createCard(deck, { front: "The weather is very good today.", word: "weather" });
  await loginAs(context, me);
  await page.addInitScript(FAKE_SPEECH_CHROME);
  await page.goto(`/decks/${deck}/study`);
  const spoken = () => page.evaluate(() => window.__spoken);
  await expect.poll(spoken).toEqual(["I like to walk in the park."]);

  await page.keyboard.press("ArrowRight"); // めくる（読み上げを止める）
  await page.keyboard.press("ArrowRight"); // 覚えている → 次のカードを読み上げる
  await expect.poll(spoken).toEqual(["I like to walk in the park.", "The weather is very good today."]);

  // 読み上げ中に ← で前のカードに戻る（止めた直後に読み上げると消える Chrome の癖があっても、読み上げる）
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".study-front")).toHaveText("I like to walk in the park.");
  await expect.poll(spoken).toEqual([
    "I like to walk in the park.",
    "The weather is very good today.",
    "I like to walk in the park.",
  ]);

  // 最後のカードで ← を続けると、同じカードが「もう一度」で何度も出る。出るたびに読み上げる
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight"); // 1枚目は覚えている → 残りは2枚目だけ
  await expect(page.locator(".study-front")).toHaveText("The weather is very good today.");
  for (let i = 0; i < 2; i++) {
    const before = (await spoken()).length;
    await page.keyboard.press("ArrowRight"); // めくる
    await page.keyboard.press("ArrowLeft"); // 覚えていない
    await expect(page.locator(".study-card .tag")).toHaveText("もう一度");
    await expect.poll(spoken).toHaveLength(before + 1);
  }
  await shot(page, testInfo, "1. 同じカードがもう一度出ても、そのたびに読み上げた");
});

// 読み上げの偽物（読み終わりも起こす）。読み上げると 300 ミリ秒後に「読み終わった」になる
const FAKE_SPEECH_WITH_END = `
window.__spoken = [];
let current = null;
window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
Object.defineProperty(window, "speechSynthesis", {
  value: {
    get speaking() { return current !== null; },
    get pending() { return false; },
    get paused() { return false; },
    speak(u) {
      window.__spoken.push(u.text);
      current = u;
      setTimeout(() => { if (current === u) { current = null; u.onend && u.onend(); } }, 300);
    },
    cancel() { current = null; },
    resume() {},
    getVoices() { return []; },
    addEventListener() {},
    removeEventListener() {},
  },
});
`;

test("UI-37 キーワードから物語を作る: いまのレベルと1つ上の段が出る。プロンプトを作り、AI の答えを貼ると物語の単語帳ができ、使った語がカードになる", async ({ page, context }, testInfo) => {
  await loginAs(context, me);
  await page.goto("/");
  await page.getByRole("link", { name: "物語を作る" }).click();
  await expect(page.getByRole("heading", { name: "物語を作る" })).toBeVisible();
  await page.getByLabel(/キーワードから/).check();
  await expect(page.getByText("英検準1級（5,001〜8,000 番の単語）")).toBeVisible();
  await page.getByLabel("キーワード", { exact: true }).fill("近未来 AIに追われる 人間が弱者");
  await page.getByRole("radio", { name: "短め（約150語）" }).last().check();
  await shot(page, testInfo, "1. キーワードから: いまのレベル（英検2級）と、覚える単語の段（英検準1級）が出る");
  await page.getByRole("button", { name: "プロンプトを作る" }).last().click();
  const prompt = page.locator(".prompt-box textarea").last();
  await expect(prompt).toContainText("近未来 AIに追われる 人間が弱者");
  await expect(prompt).toContainText("8 個ほど選び");
  await shot(page, testInfo, "2. プロンプトができる（候補の単語から、AI がキーワードに合うものを選ぶ）");

  // AI の代わりに、候補の最初の2語を使った答えを作って貼る
  const text = await prompt.inputValue();
  const candidates = text.split("# 候補の語句")[1].split("# 出力の形式")[0].match(/^- ([a-z]+)$/gm).map((l) => l.slice(2));
  const [a, b] = candidates;
  const answer = [
    "タイトル: The Hunt",
    `[1] The robot said the word ${a} twice.`,
    "訳: ロボットはその語を2回言った。",
    `語句: ${a} = 名詞「テスト」【その語】`,
    `[2] Then the girl wrote ${b} on the wall.`,
    "訳: そして少女は壁に書いた。",
    "[3] They ran away.",
    "訳: 彼らは逃げた。",
  ].join("\n");
  await page.locator(".ai-answer").last().fill(answer);
  await page.getByRole("button", { name: "物語の単語帳を作る" }).last().click();
  await expect(page).toHaveURL(/\/decks\/\d+$/);
  await expect(page.getByRole("heading", { name: "物語: The Hunt" })).toBeVisible();
  const { rows } = await db().query(
    "SELECT t.word FROM card_targets t JOIN cards c ON c.id = t.card_id JOIN decks d ON d.id = c.deck_id WHERE d.user_id = $1 ORDER BY c.id",
    [me.id]
  );
  expect(rows.map((r) => r.word)).toEqual([a, b]);
  await shot(page, testInfo, "3. 答えを貼ると物語の単語帳ができ、使った2語がカードになる");
});


test("UI-38 物語を作る画面: 名前の長い単語帳があっても、パソコンでもスマホでも、選ぶ欄・スライダー・入力欄が枠からはみ出さない", async ({ page, context }, testInfo) => {
  await createDeck(me.id, {
    name: "Grand Train Tour of Switzerland: The ride of a lifetime | Switzerland Tourism — a very long video title that goes on and on",
  });
  await loginAs(context, me);
  const outside = () =>
    page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll(".add-form input, .add-form select, .add-form textarea")) {
        if (!el.offsetParent) continue;
        const box = el.closest(".add-form").getBoundingClientRect();
        if (el.getBoundingClientRect().right > box.right + 0.5) bad.push(el.name || el.type);
      }
      if (document.documentElement.scrollWidth > window.innerWidth) bad.push("page");
      return bad;
    });
  for (const [label, size] of [["パソコン", { width: 1100, height: 800 }], ["スマホ", { width: 390, height: 844 }]]) {
    await page.setViewportSize(size);
    await page.goto("/stories/new");
    expect(await outside()).toEqual([]);
    await shot(page, testInfo, `${label}: 覚えた単語から（長い単語帳の名前でもはみ出さない）`);
    await page.getByLabel(/キーワードから/).check();
    expect(await outside()).toEqual([]);
  }
  await page.setViewportSize({ width: 1100, height: 800 });
});

test("UI-18 物語のスライド: 1文ずつ大きく出し、使った単語を強調する。自動再生で読み上げて次へ進む。再生した時間はリスニングとして記録する", async ({ page, context }, testInfo) => {
  const sentences = [
    { text: "A fox walked into the quiet forest.", translation: "キツネが静かな森に歩いて入った。" },
    { text: "It found a tiny glowing stone.", translation: "小さな光る石を見つけた。" },
  ];
  const { rows } = await db().query(
    "INSERT INTO decks (user_id, name, kind, sentences) VALUES ($1, '物語: The Fox', 'story', $2) RETURNING id",
    [me.id, JSON.stringify(sentences)]
  );
  const deck = rows[0].id;
  await createCard(deck, { front: sentences[0].text, word: "quiet" });
  await createCard(deck, { front: sentences[1].text, word: "glowing" });
  await loginAs(context, me);
  await page.addInitScript(FAKE_SPEECH_WITH_END);
  await page.goto(`/decks/${deck}`);

  await page.getByRole("button", { name: "スライドで見る" }).click();
  const slides = page.getByRole("dialog", { name: "物語のスライド" });
  await expect(slides).toBeVisible();
  await expect(slides.locator(".slide-title")).toHaveText("The Fox"); // 1枚目は題名
  await expect(slides).toContainText("quiet");
  await expect(slides.locator(".slide-count")).toHaveText("0 / 2");
  await shot(page, testInfo, "1. スライドを開くと、題名と使った単語が出る");

  await page.keyboard.press("ArrowRight");
  await expect(slides.locator(".slide-sentence")).toHaveText(sentences[0].text);
  await expect(slides.locator(".slide-sentence mark")).toHaveText("quiet");
  await expect(slides.locator(".slide-count")).toHaveText("1 / 2");
  await expect(slides.locator(".slide-ja")).toHaveCount(0); // 和訳は初めは出さない
  await slides.getByLabel("和訳を表示").check();
  await expect(slides.locator(".slide-ja")).toHaveText(sentences[0].translation);
  await shot(page, testInfo, "2. 1文ずつ大きく出し、使った単語を強調する。和訳も出せる");

  // 自動再生: 今の文を読み上げ、読み終わったら次の文へ。最後の文を読み終わったら止まる
  await slides.getByRole("button", { name: "▶ 自動再生" }).click();
  await expect.poll(() => page.evaluate(() => window.__spoken)).toEqual([sentences[0].text, sentences[1].text]);
  await expect(slides.locator(".slide-sentence")).toHaveText(sentences[1].text);
  await expect(slides.getByRole("button", { name: "▶ 自動再生" })).toBeVisible({ timeout: 10_000 });
  await shot(page, testInfo, "3. 自動再生で、読み上げながら最後の文まで進んだ");

  // ← で戻れる。Esc で閉じる
  await page.keyboard.press("ArrowLeft");
  await expect(slides.locator(".slide-sentence")).toHaveText(sentences[0].text);
  await page.keyboard.press("Escape");
  await expect(slides).toHaveCount(0);

  // 自動再生していた時間（2文 + 間）が、この単語帳のリスニングとして記録される
  await page.goto("/stats");
  await expect.poll(() => studySeconds(me.id, "listening")).toBeGreaterThanOrEqual(1);
  const { rows: t } = await db().query("SELECT DISTINCT deck_id FROM study_time WHERE user_id = $1", [me.id]);
  expect(t).toEqual([{ deck_id: deck }]);
});

test("UI-19 物語の場面の絵: 場面ごとに指示文が出る。画像を取り込むと、場面の欄とスライドに絵が出る。消せる", async ({ page, context }, testInfo) => {
  const sentences = Array.from({ length: 6 }, (_, i) => ({ text: `The fox walked to place number ${i + 1}.`, translation: `${i + 1}` }));
  const { rows } = await db().query(
    "INSERT INTO decks (user_id, name, kind, sentences) VALUES ($1, '物語: The Fox', 'story', $2) RETURNING id",
    [me.id, JSON.stringify(sentences)]
  );
  const deck = rows[0].id;
  await loginAs(context, me);
  await page.goto(`/decks/${deck}`);

  // 6文 → 3文ずつの2場面
  const scenes = page.locator(".scene");
  await expect(scenes).toHaveCount(2);
  await expect(page.locator(".scenes summary")).toHaveText("場面の絵（0 / 2 枚）");
  await expect(scenes.first().locator("textarea")).toHaveValue(/^Warm picture-book illustration.*place number 1\..*place number 3\.$/);
  await expect(scenes.first()).toContainText("文 1〜3");

  // 「自動で作る」の上に、隠したファイル選択が重なっていない（押すとファイル選択が開く不具合）
  const gen = scenes.first().getByRole("button", { name: "自動で作る" });
  await gen.scrollIntoViewIfNeeded();
  const hit = await gen.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const points = [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5]].map(([x, y]) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y));
    return points.map((p) => (p === el || el.contains(p) ? "button" : `${p?.tagName}.${p?.className}`));
  });
  expect(hit).toEqual(["button", "button", "button"]);
  // ファイル選択は透明にして重ねるのではなく、完全に隠す（ブラウザによっては、はみ出した部分が隣のボタンを覆う）
  await expect(scenes.first().locator('input[type="file"]')).toBeHidden();

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  );
  await scenes.first().locator('input[type="file"]').setInputFiles({ name: "scene.png", mimeType: "image/png", buffer: png });
  await expect(scenes.first().locator(".scene-image img")).toBeVisible();
  await expect(page.locator(".scenes summary")).toHaveText("場面の絵（1 / 2 枚）");
  await shot(page, testInfo, "1. 1つ目の場面に画像を取り込んだ");

  // スライド: 題名と場面1の文には絵が出る。場面2の文には出ない
  await page.getByRole("button", { name: "スライドで見る" }).click();
  const slides = page.getByRole("dialog", { name: "物語のスライド" });
  await expect(slides.locator(".slide-image")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(slides.locator(".slide-image")).toBeVisible();
  await shot(page, testInfo, "2. スライドに場面の絵が出る");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(slides.locator(".slide-sentence")).toHaveText(sentences[3].text);
  await expect(slides.locator(".slide-image")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await scenes.first().getByRole("button", { name: "絵を消す" }).click();
  await expect(scenes.first().locator(".scene-noimage")).toBeVisible();
  await expect(page.locator(".scenes summary")).toHaveText("場面の絵（0 / 2 枚）");
});

test("UI-20 はじめの4ステップ: 新しいユーザーのトップに出る。終わったステップにチェックが付き、次の行き先に進める。閉じると出なくなる", async ({ page, context }, testInfo) => {
  await loginAs(context, me);
  await page.goto("/");
  const panel = page.getByRole("region", { name: /はじめの4ステップ/ });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("0 / 4 完了");
  await expect(panel.getByRole("link", { name: "設定へ" })).toHaveAttribute("href", "/settings");
  await expect(panel.getByRole("link", { name: "単語帳を作る" })).toHaveAttribute("href", "/decks/new");
  // 3・4 は、前が終わるまで行き先がない
  await expect(panel.getByRole("link", { name: "字幕を貼る" })).toHaveCount(0);
  await shot(page, testInfo, "1. 新しいユーザーのトップ");

  // 単語帳を作ると 2 にチェックが付き、3 の「字幕を貼る」がその単語帳の取り込みへ
  const deck = await createDeck(me.id, { name: "最初の動画" });
  await page.reload();
  await expect(panel).toContainText("1 / 4 完了");
  await expect(panel.getByRole("link", { name: "字幕を貼る" })).toHaveAttribute("href", `/decks/${deck}/import`);
  await shot(page, testInfo, "2. 単語帳を作ると、次は字幕を貼る");

  await panel.getByRole("button", { name: "閉じる" }).click();
  await expect(panel).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "単語帳" })).toBeVisible();
  await expect(page.getByRole("region", { name: /はじめの4ステップ/ })).toHaveCount(0);
});

test("UI-21 はじめの4ステップの途中: レベルを保存すると「次へ」でトップに戻れる。新しい単語帳の画面に手順が出て、作るとそのまま字幕を貼る画面へ進む", async ({ page, context }, testInfo) => {
  await loginAs(context, me);
  await page.goto("/");
  await page.getByRole("link", { name: "設定へ" }).click();
  await page.getByRole("button", { name: "レベルを保存" }).click();
  const next = page.getByRole("link", { name: /次へ：動画を選んで、単語帳を作る/ });
  await expect(next).toBeVisible();
  await shot(page, testInfo, "1. レベルを保存すると「次へ」が出る");
  await next.click();
  const panel = page.getByRole("region", { name: /はじめの4ステップ/ });
  await expect(panel).toContainText("1 / 4 完了");

  await panel.getByRole("link", { name: "単語帳を作る" }).click();
  const guide = page.getByRole("region", { name: "単語帳の作り方" });
  await expect(guide).toBeVisible();
  await expect(page.getByRole("link", { name: "動画を探す" }).and(page.locator("main a"))).toHaveCount(0);
  await shot(page, testInfo, "2. 新しい単語帳の画面に手順が出る");
  await page.getByLabel("単語帳の名前").fill("最初の動画");
  await page.getByRole("button", { name: "単語帳を作成" }).click();
  await expect(page).toHaveURL(/\/decks\/\d+\/import$/);
  await expect(page.getByRole("heading", { name: "字幕から例文を追加" })).toBeVisible();
  await shot(page, testInfo, "3. 作るとそのまま字幕を貼る画面へ");
});


test("UI-22 字幕の入れ方: 「2つある」と、方法1（Claude に取ってきてもらう）を枠で出す。つないでいなければ設定へ。方法2（自分でコピー）は、閉じると1行だけになり、読み込み直しても1行のまま。押せばまた読める", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "動画" });
  await loginAs(context, me);
  await page.goto(`/decks/${deck}/import`);
  await expect(page.getByText("字幕の入れ方は2つあります。")).toBeVisible();
  const ai = page.getByRole("region", { name: "方法1: Claude に字幕を取ってきてもらう" });
  await expect(ai).toBeVisible();
  // つないでいないので、頼む文の代わりに、設定の「AI とつなぐ」へ案内する
  await expect(ai.getByRole("link", { name: "設定の「AI とつなぐ」" })).toHaveAttribute("href", "/settings?tab=ai");
  await expect(ai.getByRole("button", { name: "頼む文をコピー" })).toHaveCount(0);
  const help = page.getByRole("region", { name: "方法2: 自分で字幕をコピーして貼る" });
  await expect(help).toBeVisible();
  await expect(help.getByText("「文字起こしを表示」を押す")).toBeVisible();
  await shot(page, testInfo, "1. 字幕の入れ方が2つ出る。方法1（Claude）は、つないでいないので設定へ案内する。方法2は開いて出る");

  await help.getByRole("button", { name: "閉じる" }).click();
  await expect(help).toHaveCount(0);
  const line = page.locator("details.help");
  await expect(line).toBeVisible();
  await expect(line.getByText("「文字起こしを表示」を押す")).toBeHidden();

  await page.reload();
  await expect(page.getByRole("region", { name: "方法2: 自分で字幕をコピーして貼る" })).toHaveCount(0);
  await expect(line.locator("summary")).toHaveText("方法2: 自分で字幕をコピーして貼る");
  await expect(ai).toBeVisible(); // 方法1 は閉じない
  await shot(page, testInfo, "2. 方法2を閉じたあとは1行だけ。方法1は出たまま");
  await line.locator("summary").click();
  await expect(line.getByText("「文字起こしを表示」を押す")).toBeVisible();
});

// 画面を指で左右にスワイプする（touchstart → touchend）。from / to は横の位置
async function swipe(page, from, to, y = 400) {
  await page.evaluate(
    ([a, b, y]) => {
      const el = document.elementFromPoint(a, y) ?? document.body;
      const touch = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
      el.dispatchEvent(new TouchEvent("touchstart", { touches: [touch(a)], changedTouches: [touch(a)], bubbles: true }));
      el.dispatchEvent(new TouchEvent("touchend", { touches: [], changedTouches: [touch(b)], bubbles: true }));
    },
    [from, to, y]
  );
}

test.describe("iPhone の大きさ（タッチ）", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("UI-23 キーボードのない端末: 学習画面は白いカードを画面の6割より高く広げ、カードのタップで → （答えを見る・覚えている）、左へのスワイプで ← （前へ・覚えていない）。右へのスワイプではなにもしない。物語のスライドは本のページの向き（左へ = 次）。案内もタッチ用になる", async ({ page, context }, testInfo) => {
    const deck = await createDeck(me.id, { name: "スワイプの単語帳" });
    await createCard(deck, { front: "I was skeptical at first.", back: "最初は疑っていた", word: "skeptical" });
    await loginAs(context, me);

    await page.goto(`/decks/${deck}/study`);
    await expect(page.getByText("カードをタップで答えを見る、左へスワイプで前のカードに戻る")).toBeVisible();
    await shot(page, testInfo, "1. iPhone の大きさでは、タップとスワイプの案内が出る");

    // 右へのスワイプでは、なにもしない
    await swipe(page, 100, 300);
    await expect(page.getByText("最初は疑っていた")).toHaveCount(0);
    // 読み上げのボタンをタップしても、めくらない
    await page.locator(".study-card .speak-row button").first().tap();
    await expect(page.getByText("最初は疑っていた")).toHaveCount(0);

    // 白いカードが画面の6割より高く広がっていて、カードの下のほう（文のない所）をタップしてもめくれる
    const card = page.locator(".study-card");
    const box = await card.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(844 * 0.6);
    await card.tap({ position: { x: box.width / 2, y: box.height - 30 } });
    await expect(page.getByText("最初は疑っていた")).toBeVisible();
    await expect(page.getByText("カードをタップで「覚えている」、左へスワイプで「覚えていない」")).toBeVisible();
    await shot(page, testInfo, "2. カードをタップすると、答えが出る（→ と同じ）");

    await swipe(page, 300, 100);
    await expect(page.getByText(/やり直し 1 枚/)).toBeVisible();
    await shot(page, testInfo, "3. 左へスワイプすると「覚えていない」（← と同じ）。やり直しに回る");

    // 短い動き（指のぶれ）では、なにもしない
    await swipe(page, 100, 130);
    await expect(page.getByText("最初は疑っていた")).toHaveCount(0);

    await page.locator(".study-front").tap();
    await expect(page.getByText("最初は疑っていた")).toBeVisible();
    await page.locator(".study-front").tap();
    await expect(page.getByText(/覚えている 1 回 \/ 覚えていない 1 回/)).toBeVisible();
    await shot(page, testInfo, "4. カードを2回タップすると、答えを見て「覚えている」。終わりの表示になる");
    await expect
      .poll(async () => {
        const { rows } = await db().query("SELECT remembered FROM review_logs WHERE deck_id = $1 ORDER BY id", [deck]);
        return rows.map((r) => r.remembered);
      })
      .toEqual([false, true]);

    // 物語のスライド: 指を左へ動かすと次の文、右へ動かすと前へ
    const sentences = [{ text: "A fox walked into the quiet forest.", translation: "" }];
    const { rows } = await db().query(
      "INSERT INTO decks (user_id, name, kind, sentences) VALUES ($1, '物語: The Fox', 'story', $2) RETURNING id",
      [me.id, JSON.stringify(sentences)]
    );
    await createCard(rows[0].id, { front: sentences[0].text, word: "quiet" });
    await page.goto(`/decks/${rows[0].id}`);
    await page.getByRole("button", { name: "スライドで見る" }).click();
    const slides = page.getByRole("dialog", { name: "物語のスライド" });
    await expect(slides.getByText("左へスワイプで次へ")).toBeVisible();
    await expect(slides.getByText("→ で次へ")).toBeHidden();
    await swipe(page, 300, 100);
    await expect(slides.locator(".slide-count")).toHaveText("1 / 1");
    await shot(page, testInfo, "5. スライドでは、左へスワイプすると次の文へ");
    await swipe(page, 100, 300);
    await expect(slides.locator(".slide-count")).toHaveText("0 / 1");
  });
});

test("UI-24 パソコン（マウス）では、スワイプの案内を出さない（キーの案内だけ）。カードも画面いっぱいには広げない", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "パソコンの単語帳" });
  await createCard(deck, { front: "I was skeptical at first.", word: "skeptical" });
  await loginAs(context, me);
  await page.goto(`/decks/${deck}/study`);
  await expect(page.getByRole("button", { name: /答えを見る/ })).toBeVisible();
  await expect(page.getByText("カードをタップで答えを見る、左へスワイプで前のカードに戻る")).toBeHidden();
  // パソコンでは、カードを画面いっぱいには広げない
  expect((await page.locator(".study-card").boundingBox()).height).toBeLessThan(400);
  await shot(page, testInfo, "1. パソコンでは、スワイプの案内は出ない");
});

test("UI-25 パスキー: 設定の画面で登録し、ログアウトしたあと「パスキーでログイン」で入れる。削除すると、そのパスキーでは入れない", async ({ page, context }, testInfo) => {
  // Chromium の、偽物のパスキーの端末（指紋・顔の確認は自動で通る）
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await loginAs(context, me);

  await page.goto("/settings?tab=account");
  await expect(page.getByText("まだ登録していません。")).toBeVisible();
  await shot(page, testInfo, "1. 設定の画面に「パスキー」の欄がある");
  await page.getByLabel(/名前（任意/).fill("Mac");
  await page.getByRole("button", { name: "この端末にパスキーを登録" }).click();
  await expect(page.getByText("パスキーを登録しました")).toBeVisible();
  await expect(page.locator(".passkey-list li")).toHaveCount(1);
  await expect(page.locator(".passkey-list")).toContainText("Mac");
  await shot(page, testInfo, "2. 登録すると、一覧に出る");

  await page.locator("header").getByRole("button", { name: "ログアウト" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/login?next=%2Fstats");
  await shot(page, testInfo, "3. ログインの画面に「パスキーでログイン」がある");
  await page.getByRole("button", { name: "パスキーでログイン" }).click();
  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.locator("header").getByRole("button", { name: "ログアウト" })).toBeVisible();
  await shot(page, testInfo, "4. パスワードを入れずに、パスキーでログインできた（元の画面に戻る）");
  const { rows } = await db().query("SELECT last_used_at FROM passkeys WHERE user_id = $1", [me.id]);
  expect(rows[0].last_used_at).not.toBeNull();

  await page.goto("/settings?tab=account");
  page.once("dialog", (d) => d.accept());
  await page.locator(".passkey-list").getByRole("button", { name: "削除" }).click();
  await expect(page.getByText("まだ登録していません。")).toBeVisible();
  await page.locator("header").getByRole("button", { name: "ログアウト" }).click();
  await page.getByRole("button", { name: "パスキーでログイン" }).click();
  await expect(page.locator(".passkey-login").getByRole("alert")).toContainText(/ログインできませんでした|キャンセル/);
  await expect(page).toHaveURL(/\/login/);
  await shot(page, testInfo, "5. 削除したパスキーでは、ログインできない");
});

test("UI-26 おためし: 登録せずに試す → 同意して始める → サンプルの動画が出る・単語帳を作れる → 「おためしを終える」で、アカウントごと削除される", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByRole("link", { name: "登録せずに試す（1日）" }).first().click();
  await expect(page).toHaveURL(/\/try$/);
  await expect(page.getByText("アカウントごと自動で削除されます")).toBeVisible();
  await shot(page, testInfo, "1. 説明の画面。1日で削除されること、作れる量、使えない機能が書いてある");

  await page.getByLabel(/すべて削除されることを確かめました/).check();
  await page.getByLabel(/利用規約を読み、同意します/).check();
  await page.getByRole("button", { name: "おためしを始める" }).click();
  await expect(page).toHaveURL(/\/$/);
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "おためし中（あと 24 時間）" })).toBeVisible();
  await expect(header.getByRole("button", { name: "ログアウト" })).toHaveCount(0);
  // すぐ試せる単語帳（動画と物語）が、最初から2冊入っている
  await expect(page.getByText("物語: The First Pancake")).toBeVisible();
  await expect(page.getByText(/Grand Train Tour of Switzerland/).first()).toBeVisible();
  // はじめのステップは、レベルのあと「A. サンプルで試す」と「B. 自分で作る」に分かれる
  const sampleRoute = page.getByRole("region", { name: "A. サンプルの単語帳で試す" });
  await expect(sampleRoute.getByRole("link", { name: "学習する" })).toHaveAttribute("href", /\/decks\/\d+\/study$/);
  await expect(sampleRoute.getByRole("link", { name: "文を選ぶ" })).toHaveAttribute("href", /\/decks\/\d+\/import$/);
  const ownRoute = page.getByRole("region", { name: "B. 自分で動画を選んで、単語帳を作る" });
  await expect(ownRoute.getByRole("link", { name: "単語帳を作る" })).toHaveAttribute("href", "/decks/new");
  await shot(page, testInfo, "1b. 始めた直後のトップ。はじめのステップが「A. サンプルで試す」と「B. 自分で作る」に分かれる");
  await page.goto("/decks/new");
  const samples = page.getByRole("region", { name: "おためし用のサンプル動画" });
  await expect(samples.getByRole("listitem")).toHaveCount(2);
  // 「YouTube で開く」は、別のタブで YouTube の動画を開く
  const open = samples.getByRole("link", { name: /YouTube で開く/ }).first();
  await expect(open).toHaveAttribute("href", "https://www.youtube.com/watch?v=jKi2SvWOCXc");
  await expect(open).toHaveAttribute("target", "_blank");
  await samples.getByRole("button", { name: "この動画を使う" }).first().click();
  await expect(page.getByLabel(/YouTube の URL/)).toHaveValue("https://www.youtube.com/watch?v=jKi2SvWOCXc");
  await shot(page, testInfo, "2a. 新しい単語帳の画面に、サンプルの動画が出る。「YouTube で開く」で別のタブに動画、「この動画を使う」で URL が入る");

  // 単語帳を作ると字幕を貼る画面へ。URL の横の「YouTube で開く」で、字幕をコピーする動画を別のタブで開ける
  await expect(page.getByLabel("単語帳の名前")).not.toHaveValue("");
  await page.getByRole("button", { name: "単語帳を作成" }).click();
  await expect(page).toHaveURL(/\/decks\/\d+\/import$/);
  await expect(page.getByLabel(/YouTube の URL/)).toHaveValue("https://www.youtube.com/watch?v=jKi2SvWOCXc");
  const openVideo = page.locator(".url-row").getByRole("link", { name: /YouTube で開く/ });
  await expect(openVideo).toHaveAttribute("href", "https://www.youtube.com/watch?v=jKi2SvWOCXc");
  await expect(openVideo).toHaveAttribute("target", "_blank");
  await shot(page, testInfo, "2b. 単語帳を作ると字幕を貼る画面へ。URL の横の「YouTube で開く」で、動画を別のタブで開ける");
  await page.getByLabel(/YouTube の URL/).fill("not a url");
  await expect(openVideo).toHaveCount(0);

  const { rows } = await db().query("SELECT id FROM users WHERE guest_expires_at IS NOT NULL");
  expect(rows).toHaveLength(1);
  await createDeck(rows[0].id, { name: "おためしの単語帳" });
  await page.goto("/");
  await expect(page.getByText("おためしの単語帳")).toBeVisible();
  await shot(page, testInfo, "2. おためしが始まった。画面の上に「おためし中（あと 24 時間）」。最初から動画と物語の単語帳が入っていて、自分でも単語帳を作れる");

  await header.getByRole("link", { name: /おためし中/ }).click();
  await expect(page.getByRole("heading", { name: "おためし中" })).toBeVisible();
  await page.getByRole("button", { name: "おためしを終える" }).click();
  await shot(page, testInfo, "3. 設定の画面で「おためしを終える」を押すと、確かめる文が出る");
  await page.getByRole("button", { name: "削除して終える" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(header.getByRole("link", { name: "ログイン" })).toBeVisible();
  await expect.poll(async () => (await db().query("SELECT count(*)::int AS n FROM users WHERE guest_expires_at IS NOT NULL")).rows[0].n).toBe(0);
  expect((await db().query("SELECT count(*)::int AS n FROM decks WHERE name = 'おためしの単語帳'")).rows[0].n).toBe(0);
  await shot(page, testInfo, "4. 終えると、アカウントと単語帳が削除され、ホームページに戻る");
});

test("UI-27 管理者の画面: 管理者にだけヘッダーに「管理」が出て、全体の数・日ごとの推移・利用者の一覧が見える。ID を押すと、その人の詳しい情報と動きが見える。ほかの人は開けない", async ({ page, context }, testInfo) => {
  const admin = await createUser("admin");
  const deck = await createDeck(me.id, { name: "Deck" });
  const card = await createCard(deck, { front: "Hello world." });
  await db().query("INSERT INTO review_logs (card_id, deck_id, remembered) VALUES ($1, $2, true)", [card, deck]);
  await db().query("INSERT INTO study_time (user_id, kind, seconds) VALUES ($1, 'vocab', 600)", [me.id]);

  await loginAs(context, me);
  await page.goto("/");
  const header = page.locator(".site-header");
  await expect(header.getByRole("link", { name: "統計" })).toBeVisible();
  await expect(header.getByRole("link", { name: "管理" })).toHaveCount(0);
  const res = await page.goto("/admin");
  expect(res.status()).toBe(404);

  await context.clearCookies();
  await loginAs(context, admin);
  await page.goto("/");
  await header.getByRole("link", { name: "管理" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "全体の数" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /日ごとの推移/ })).toBeVisible();
  await expect(page.locator(".stat-tile").filter({ hasText: "登録ユーザー" }).locator(".stat-value")).toHaveText("3");
  await expect(page.locator(".table-view:not(.admin-users) tbody tr")).toHaveCount(30);
  await shot(page, testInfo, "1. 管理者の画面。ユーザーの数・使った人・使われ方と、直近30日の推移");

  const users = page.locator(".admin-users");
  await expect(users.locator("tbody tr")).toHaveCount(3);
  await users.scrollIntoViewIfNeeded();
  await shot(page, testInfo, "2. 利用者の一覧。最後に使った順。ID を押すと詳しい画面へ");
  await users.getByRole("link", { name: "me", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/users/${me.id}$`));
  await expect(page.getByRole("heading", { level: 1, name: "me" })).toBeVisible();
  await expect(page.getByText("「Deck」で記憶テストに 1 問答えた（覚えている 1・覚えていない 0）")).toBeVisible();
  await expect(page.getByText("Hello world.")).toHaveCount(0);
  await shot(page, testInfo, "3. 利用者の詳しい画面。この人について・これまでの数・日ごとの回答数・日ごとの動き（カードの文は出さない）");

  await context.clearCookies();
  await loginAs(context, me);
  expect((await page.goto(`/admin/users/${me.id}`)).status()).toBe(404);
});

test("UI-28 新規登録: ID とパスワードで登録すると、復旧コードが一度だけ出る。パスワードを忘れても、ID と復旧コードで作り直してログインできる", async ({ page }, testInfo) => {
  await page.goto("/signup");
  await page.locator('input[name="username"]').fill("Hanako_01");
  await page.locator('input[name="password"]').fill("firstpass1");
  await page.locator('input[name="password2"]').fill("firstpass1");
  await page.getByLabel(/利用規約を読み、同意します/).check();
  await shot(page, testInfo, "1. 新規登録。メールアドレスはいらない。利用規約への同意のチェックがある");
  await page.getByRole("button", { name: "登録する" }).click();

  const code = page.getByLabel("復旧コード");
  await expect(code).toHaveText(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  await expect(page.getByText("ID は hanako_01 です")).toBeVisible();
  const recovery = (await code.textContent()).trim();
  await shot(page, testInfo, "2. 登録すると、ID（小文字にしたもの）と復旧コードが出る");
  await page.getByRole("link", { name: "メモしたので、はじめる" }).click();
  await expect(page).toHaveURL(/\/\?notice=welcome$/);

  await page.locator("header").getByRole("button", { name: "ログアウト" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("link", { name: /パスワードを忘れた/ }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.locator('input[name="username"]').fill("hanako_01");
  await page.locator('input[name="code"]').fill(recovery.toLowerCase());
  await page.locator('input[name="password"]').fill("secondpass2");
  await page.locator('input[name="password2"]').fill("secondpass2");
  await shot(page, testInfo, "3. パスワードを忘れたとき: ID と復旧コードと、新しいパスワードを入れる");
  await page.getByRole("button", { name: "パスワードを作り直してログイン" }).click();

  const next = page.getByLabel("復旧コード");
  await expect(next).toHaveText(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  expect((await next.textContent()).trim()).not.toBe(recovery);
  await shot(page, testInfo, "4. 作り直すとログインし、新しい復旧コードが出る（前のコードは使えない）");
  await page.getByRole("link", { name: "メモしたので、つづける" }).click();
  await expect(page.locator("header").getByRole("button", { name: "ログアウト" })).toBeVisible();
});

test("UI-29 利用規約: どの画面の下にもリンクがあり、ログインしなくても読める。まだ同意していない人は、ログインすると同意の画面になり、同意するまでほかの画面は使えない", async ({ page, context }, testInfo) => {
  await page.goto("/login");
  await page.locator(".site-footer").getByRole("link", { name: "利用規約" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { name: "利用規約" })).toBeVisible();
  await expect(page.getByText(/責任を負いません/).first()).toBeVisible();
  await shot(page, testInfo, "1. 利用規約。ログインしていなくても読める");

  const old = await createUser("olduser");
  await db().query("UPDATE users SET terms_version = NULL, terms_agreed_at = NULL WHERE id = $1", [old.id]);
  await loginAs(context, old);
  await page.goto("/stats");
  await expect(page).toHaveURL(/\/agree$/);
  await expect(page.getByText("無料の、実験中のサービスです。")).toBeVisible();
  await shot(page, testInfo, "2. まだ同意していない人は、どの画面を開いても同意の画面になる（大事なところのまとめ）");

  await page.getByRole("button", { name: "同意して使う" }).click();
  await expect(page).toHaveURL(/\/agree$/); // チェックしないと進めない（ブラウザが止める）
  await page.getByLabel(/利用規約を読み、同意します/).check();
  await page.getByRole("button", { name: "同意して使う" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "統計" })).toBeVisible();
  const { rows } = await db().query("SELECT terms_version, terms_agreed_at FROM users WHERE id = $1", [old.id]);
  expect(rows[0].terms_version).toBe(2);
  expect(rows[0].terms_agreed_at).not.toBeNull();
  await shot(page, testInfo, "3. 同意すると、ふつうに使える");
});

test("UI-30 AI のアプリとつなぐ: 設定の画面で API の鍵を作ると、鍵が一度だけ出て、つなぎ方が出る。その鍵で MCP の窓口から自分の単語帳が読める。削除すると読めなくなる", async ({ page, context, request }, testInfo) => {
  const user = await createUser("mcpuser");
  await createDeck(user.id, { name: "Friends S1" });
  await loginAs(context, user);
  await page.goto("/settings?tab=ai");
  await expect(page.getByRole("heading", { name: /Claude とつなぐ/ })).toBeVisible();
  await page.getByLabel(/鍵の名前/).fill("Claude Desktop");
  await page.getByRole("button", { name: "API の鍵を作る" }).click();
  await expect(page).toHaveURL(/\/settings\?tab=ai$/); // 確認のチェックをしないと作れない（ブラウザが止める）
  await expect(page.getByLabel("API の鍵")).toHaveCount(0);
  await page.getByLabel(/単語帳・カードの内容が渡り/).check();
  await page.getByRole("button", { name: "API の鍵を作る" }).click();
  const keyBox = page.getByLabel("API の鍵");
  await expect(keyBox).toBeVisible();
  const key = (await keyBox.textContent()).trim();
  expect(key).toMatch(/^fck_/);
  await expect(page.getByText(`claude mcp add --transport http flashcard`)).toBeVisible();
  await shot(page, testInfo, "1. 鍵ができた。今だけ表示して、AI のアプリでのつなぎ方を出す");

  const call = (k) =>
    request.post("/api/mcp", {
      headers: { authorization: `Bearer ${k}`, "content-type": "application/json" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_decks", arguments: {} } },
    });
  const res = await call(key);
  expect(res.status()).toBe(200);
  expect((await res.json()).result.structuredContent.decks.map((d) => d.name)).toEqual(["Friends S1"]);

  await page.reload();
  await expect(page.getByLabel("API の鍵")).toHaveCount(0); // 鍵そのものは、もう出ない
  await expect(page.getByText(key.slice(0, 8) + "…", { exact: false })).toBeVisible();
  await shot(page, testInfo, "2. 一覧には名前と先頭の数文字だけ");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "削除" }).click();
  await expect(page.locator(".api-keys li", { hasText: "Claude Desktop" })).toHaveCount(0);
  expect((await call(key)).status()).toBe(401);
  await shot(page, testInfo, "3. 削除すると一覧から消え、その鍵では読めない");
});

test("UI-31 機能の要望: ログインしていない人が、トップのリンクから要望の画面を開き、選んで短く書いて送る。管理者は要望の画面で読める", async ({ page, context }, testInfo) => {
  await page.goto("/");
  await page.getByRole("link", { name: "機能の要望を送る →" }).click();
  await expect(page).toHaveURL(/\/requests$/);
  await expect(page.getByText("一つ一つにお返事はしません")).toBeVisible();

  await page.locator('select[name="category"]').selectOption("study");
  await page.getByLabel("新しい機能がほしい").check();
  await page.locator('textarea[name="situation"]').fill("記憶テストのとき、前のカードに戻れない");
  await page.locator('textarea[name="wish"]').fill("← で前のカードに戻れるとうれしい");
  await page.getByLabel("ないと不便").check();
  await page.getByLabel("スマートフォン").check();
  await shot(page, testInfo, "1. 要望の画面。分類・種類・大事さを選び、短い文を2つ書く");
  await page.getByRole("button", { name: "要望を送る" }).click();
  await expect(page.getByText("要望を受け付けました。ありがとうございます。")).toBeVisible();
  await shot(page, testInfo, "2. 送ると、お礼と「お返事はできない」ことが出る");
  const { rows } = await db().query("SELECT user_id, category, kind, importance, devices FROM feature_requests");
  expect(rows).toEqual([{ user_id: null, category: "study", kind: "new", importance: 2, devices: ["phone"] }]);

  await page.getByRole("button", { name: "別の要望も出す" }).click();
  await expect(page.getByRole("button", { name: "要望を送る" })).toBeVisible();

  const admin = await createUser("admin");
  await loginAs(context, admin);
  await page.goto("/admin");
  await page.getByRole("link", { name: "要望を読む →" }).click();
  await expect(page).toHaveURL(/\/admin\/requests$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("機能の要望（1件）");
  await expect(page.locator(".req")).toContainText("← で前のカードに戻れるとうれしい");
  await expect(page.locator(".req")).toContainText("ログインしていない人");
  await shot(page, testInfo, "3. 管理者の要望の画面。分類ごとの数と、要望の一覧");
});

test("UI-32 AI に解説を頼む（試作）: 鍵があると画面に出る。頼むと AI 待ちと送る一言が出る。やめられる。AI のアプリが MCP で保存すると、画面が自動で新しくなりカードに解説が出る。鍵がない人には出ない", async ({ page, context, request }, testInfo) => {
  const deck = await createDeck(me.id, { name: "Friends S1" });
  await createCard(deck, { front: "I was skeptical about it.", word: "skeptical" });
  await createCard(deck, { front: "She practiced solely at night.", word: "solely" });
  await loginAs(context, me);

  const panel = page.locator(".ai-request");
  await page.goto(`/decks/${deck}`);
  await expect(page.getByText("I was skeptical about it.").first()).toBeVisible();
  await expect(panel).toHaveCount(0); // 鍵がないので出ない

  await page.goto("/settings?tab=ai");
  await page.getByLabel(/単語帳・カードの内容が渡り/).check();
  await page.getByRole("button", { name: "API の鍵を作る" }).click();
  const key = (await page.getByLabel("API の鍵").textContent()).trim();
  const call = async (name, args = {}) => {
    const res = await request.post("/api/mcp", {
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    expect(res.status()).toBe(200);
    return (await res.json()).result.structuredContent;
  };

  await page.goto(`/decks/${deck}`);
  await expect(panel).toContainText("つないだ AI の会社に渡ります");
  await shot(page, testInfo, "1. 鍵があると「AI に解説を頼む」が出る。渡る内容も書いてある");
  await panel.getByRole("button", { name: "2 枚を AI に頼む" }).click();
  await expect(panel.getByText("AI 待ち 2 枚")).toBeVisible();
  await expect(panel.getByText("flashcard の AI 待ちを片付けて")).toBeVisible();
  await panel.getByRole("button", { name: "頼むのをやめる" }).click();
  await panel.getByRole("button", { name: "依頼を取り消す" }).click();
  await expect(panel.getByText("AI 待ち 2 枚")).toHaveCount(0);
  expect((await call("get_ai_requests")).pending).toBe(0);

  await panel.getByRole("button", { name: "2 枚を AI に頼む" }).click();
  await expect(panel.getByText("AI 待ち 2 枚")).toBeVisible();
  await shot(page, testInfo, "2. 頼むと、AI 待ちの枚数と AI に送る一言が出る");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, testInfo, "3. スマートフォンの幅でも、横にはみ出さない");
  await page.setViewportSize({ width: 1280, height: 800 });

  const { cards } = await call("get_ai_requests");
  const [a, b] = cards;
  const result = (card, translation, meaning, form) => ({
    card_id: card.card_id,
    version: card.version,
    translation,
    targets: [{ index: 0, meaning, translation_form: form }],
    examples: [{ en: "This is an example.", ja: "これは例文です。" }],
    trivia: "語源の豆知識です。",
  });
  const saved = await call("save_card_explanations", {
    results: [
      result(a, "私はそれに懐疑的だった。", "形容詞「懐疑的な」", "懐疑的"),
      result(b, "彼女は夜だけ練習した。", "副詞「〜だけ」", "だけ"),
    ],
  });
  expect(saved).toMatchObject({ saved: 2, pending: 0 });
  // 画面を開き直さなくても、5秒ごとの確かめで新しくなる
  await expect(panel.getByText("AI が 2 枚の解説を保存しました")).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText(/AI 待ち \d/)).toHaveCount(0);
  const { rows } = await db().query("SELECT ai_translation FROM cards ORDER BY id");
  expect(rows.map((r) => r.ai_translation)).toEqual(["私はそれに懐疑的だった。", "彼女は夜だけ練習した。"]);
  await expect(page.getByText("語源の豆知識です。").first()).toBeAttached();
  await shot(page, testInfo, "4. AI のアプリが保存すると、画面が自動で新しくなる");
});

test("UI-34 字幕の整えを AI に頼む（試作）: 取り込みの画面で頼むと、待ちの回数と送る一言が出る。AI のアプリが MCP で保存すると、画面が自動で新しくなり、整えた文が使われる", async ({ page, context, request }, testInfo) => {
  const transcript = "0:05\nso um i was skeptical about the whole plan at first\n0:09\nbut it it turned out great";
  const deck = await createDeck(me.id, { name: "Friends S1", transcript });
  await loginAs(context, me);

  await page.goto("/settings?tab=ai");
  await page.getByLabel(/単語帳・カードの内容が渡り/).check();
  await page.getByRole("button", { name: "API の鍵を作る" }).click();
  const key = (await page.getByLabel("API の鍵").textContent()).trim();
  const call = async (name, args = {}) => {
    const res = await request.post("/api/mcp", {
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    expect(res.status()).toBe(200);
    return (await res.json()).result.structuredContent;
  };

  await page.goto(`/decks/${deck}/import`);
  await page.getByRole("button", { name: "文を探す" }).click();
  const panel = page.locator(".ai-request");
  await expect(panel).toContainText("字幕が、つないだ AI の会社に渡ります");
  await panel.getByRole("button", { name: "字幕の整えを AI に頼む" }).click();
  await expect(panel.getByText("AI 待ち（1 回分のうち 0 回分が済み）")).toBeVisible();
  await expect(panel.getByText("flashcard の AI 待ちを片付けて")).toBeVisible();
  await shot(page, testInfo, "1. 頼むと、待ちの回数と AI に送る一言が出る");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, testInfo, "2. スマートフォンの幅でも、横にはみ出さない");
  await page.setViewportSize({ width: 1280, height: 800 });

  const { transcript: t } = await call("get_ai_requests");
  expect(t).toMatchObject({ deck_id: deck, part: 0, parts: 1 });
  const saved = await call("save_transcript_sentences", {
    deck_id: deck,
    part: 0,
    version: t.version,
    sentences: [
      { start: 5, text: "So I was skeptical about the whole plan at first.", translation: "最初は計画全体に懐疑的でした。", glosses: [] },
      { start: 9, text: "But it turned out great.", translation: "でも、結果はすばらしかった。", glosses: [] },
    ],
  });
  expect(saved).toMatchObject({ saved: true, completed: true });
  // 画面を開き直さなくても、5秒ごとの確かめで新しくなる
  await expect(panel.getByText("AI が整えた文を保存しました")).toBeVisible({ timeout: 15000 });
  await expect(panel.getByRole("button", { name: "もう一度 AI に頼む" })).toBeVisible();
  const { rows } = await db().query("SELECT sentences FROM decks WHERE id = $1", [deck]);
  expect(rows[0].sentences.map((s) => s.text)).toEqual(["So I was skeptical about the whole plan at first.", "But it turned out great."]);
  await shot(page, testInfo, "3. AI のアプリが保存すると、画面が自動で新しくなる");
});

test("UI-33 Claude とつなぐ（OAuth・試作）: 許可の画面を開く → ログインして戻る → 許可しない / 許可する → トークンで自分の単語帳を読める → 設定の画面で解除すると読めなくなる", async ({ page, request }, testInfo) => {
  await createDeck(me.id, { name: "Friends S1" });
  await createDeck(other.id, { name: "ほかの人の単語帳" });
  // アプリの情報は、読んだあとの控えを入れておく（テストでは claude.ai につながない）
  const clientId = "https://claude.ai/oauth/e2e-client";
  const callback = "https://claude.ai/api/mcp/auth_callback";
  await db().query("INSERT INTO oauth_clients (client_id, name, redirect_uris) VALUES ($1, 'Claude', $2)", [
    clientId,
    [callback, "http://localhost/callback"],
  ]);
  await page.route("https://claude.ai/**", (route) => route.fulfill({ contentType: "text/html", body: "back to Claude" }));

  const origin = "http://localhost:3200";
  const meta = await (await request.get("/.well-known/oauth-protected-resource/api/mcp")).json();
  expect(meta).toMatchObject({ resource: `${origin}/api/mcp`, authorization_servers: [origin] });
  const server = await (await request.get("/.well-known/oauth-authorization-server")).json();
  const call = (token) =>
    request.post("/api/mcp", {
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_decks", arguments: {} } },
    });
  expect((await call()).headers()["www-authenticate"]).toContain("/.well-known/oauth-protected-resource/api/mcp");

  const verifier = "v".repeat(50);
  const authorize = (redirect = callback) =>
    `${server.authorization_endpoint}?${new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirect,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: meta.resource,
      state: "abc123",
    })}`;

  await page.goto(authorize());
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("ID", { exact: true }).fill("me");
  await page.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
  await expect(page.getByRole("heading", { name: "AI のアプリとつなぎますか？" })).toBeVisible();
  await expect(page.locator(".oauth-facts")).toContainText("me");
  await expect(page.locator(".oauth-facts")).toContainText("claude.ai");
  await shot(page, testInfo, "1. ログインすると許可の画面に戻る。相手・戻る先・できることが出る");
  await page.getByRole("button", { name: "許可しない" }).click();
  await page.waitForURL((url) => url.origin === "https://claude.ai");
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");

  const local = await page.goto(authorize("http://localhost:51234/callback"));
  expect(local.headers()["x-frame-options"]).toBe("DENY");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("今、自分で Claude Code からつなごうとしたときだけ")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, testInfo, "2. パソコンの中のアプリに戻るときは、注意が出る（スマートフォンの幅）");
  await page.setViewportSize({ width: 1100, height: 800 });

  await page.goto(authorize());
  await page.getByRole("button", { name: "許可してつなぐ" }).click();
  await page.waitForURL((url) => url.origin === "https://claude.ai");
  const back = new URL(page.url());
  expect(back.origin + back.pathname).toBe(callback);
  expect(back.searchParams.get("state")).toBe("abc123");
  expect(back.searchParams.get("iss")).toBe(server.issuer);
  const res = await request.post(server.token_endpoint, {
    form: {
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: callback,
      code: back.searchParams.get("code"),
      code_verifier: verifier,
      resource: meta.resource,
    },
  });
  expect(res.status()).toBe(200);
  const tokens = await res.json();
  const decks = (await (await call(tokens.access_token)).json()).result.structuredContent.decks;
  expect(decks.map((d) => d.name)).toEqual(["Friends S1"]);

  await page.goto("/settings?tab=ai");
  const row = page.locator(".connections li", { hasText: "Claude" });
  await expect(row).toBeVisible();
  await shot(page, testInfo, "3. 設定の画面に、つないだ Claude が出る");
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "接続を解除" }).click();
  await expect(row).toHaveCount(0);
  expect((await call(tokens.access_token)).status()).toBe(401);

  await page.goto(authorize("https://evil.example/callback"));
  await expect(page.getByRole("heading", { name: "つなげませんでした" })).toBeVisible();
  await shot(page, testInfo, "4. 戻る先が正しくないときは、アプリに戻らず、つながない");
});

test("UI-39 新しいカードは1日20枚まで出し、一覧に続けた日数と今日の分が出る。設定で枚数を変えられる", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "Big deck" });
  for (let i = 0; i < 25; i++) await createCard(deck, { front: `Sentence number ${i}.`, word: "sentence" });
  await loginAs(context, me);
  await page.goto("/");
  await expect(page.getByText("今日から続けてみましょう")).toBeVisible();
  await expect(page.getByText("今日の分 0 / 20 枚")).toBeVisible();
  await page.getByRole("link", { name: "Big deck" }).click();
  await expect(page.getByText("新しいカードは1日 20 枚まで出します（あと 5 枚は明日以降）")).toBeVisible();
  await expect(page.getByRole("link", { name: "学習する（今日 20 枚）" })).toBeVisible();
  await shot(page, testInfo, "1. 25枚あっても、今日の新しいカードは20枚。あと5枚は明日以降");

  await page.getByRole("link", { name: "学習する（今日 20 枚）" }).click();
  await page.getByRole("button", { name: /答えを見る/ }).click();
  await page.getByRole("button", { name: /覚えている/ }).click();
  await expect(page.getByText("残り 19 枚")).toBeVisible();
  // アプリの中のリンクで戻る（答えの保存が終わってから移る。page.goto だと保存より先に読み込むことがある）
  await page.getByRole("link", { name: "← Big deck" }).click();
  await expect(page.getByRole("link", { name: "学習する（今日 19 枚）" })).toBeVisible();
  await page.locator("header").getByRole("link", { name: "イマージョン単語帳" }).click();
  await expect(page.getByText("1日 続けています")).toBeVisible();
  await expect(page.getByText("今日の分 1 / 20 枚")).toBeVisible();
  await shot(page, testInfo, "2. 1枚答えると、続けた日数が1日になり、今日の分が 1 / 20 枚に");

  await page.goto("/settings");
  await page.getByLabel("1日に新しく出すカード（単語帳ごと）").selectOption("5");
  await page.getByRole("button", { name: "枚数を保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();
  await shot(page, testInfo, "3. 設定で、1日の新しいカードを5枚にした");
  await page.goto("/");
  await expect(page.getByText("今日の分 1 / 5 枚")).toBeVisible();
});

test("UI-40 出し方を「穴埋め」にすると覚えたい語が空欄になり、「聞き取り」にすると例文を隠す。答えを見ると例文が出る", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "Modes" });
  const card = await createCard(deck, { front: "I was skeptical about the plan.", word: "skeptical" });
  await db().query("UPDATE cards SET ai_translation = '私はその計画に懐疑的だった。' WHERE id = $1", [card]);
  await loginAs(context, me);
  await page.goto(`/decks/${deck}/study`);
  await page.getByLabel("出し方").selectOption("cloze");
  await expect(page.locator(".study-front")).toHaveText("I was s________ about the plan.");
  await expect(page.getByText("私はその計画に懐疑的だった。")).toBeVisible();
  await expect(page.getByRole("button", { name: /読み上げる/ })).toHaveCount(0);
  await shot(page, testInfo, "1. 穴埋め: 覚えたい語が空欄（1文字目と長さのめやす）で、和訳が手がかりに出る");
  await page.getByRole("button", { name: /答えを見る/ }).click();
  await expect(page.locator(".study-front mark")).toHaveText("skeptical");
  await shot(page, testInfo, "2. 答えを見ると、例文がそのまま出る");

  await page.reload();
  await expect(page.getByLabel("出し方")).toHaveValue("cloze"); // ブラウザに覚えている
  await page.getByLabel("出し方").selectOption("listen");
  await expect(page.getByText("聞いて、意味を思い出しましょう")).toBeVisible();
  await expect(page.getByText("I was skeptical about the plan.")).toHaveCount(0);
  await shot(page, testInfo, "3. 聞き取り: 例文を隠して、音（動画がなければ読み上げ）で聞く");
  await page.getByRole("button", { name: /答えを見る/ }).click();
  await expect(page.locator(".study-front")).toContainText("I was skeptical about the plan.");
  await page.getByLabel("出し方").selectOption("normal");
});

test("UI-41 統計に覚えた語の伸び（累計と月ごと）が出て、苦手なカードだけを学習できる", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "Hard" });
  await createCard(deck, { front: "A tricky sentence.", word: "tricky", review: { box: 0, count: 3, lapses: 3 } });
  await createCard(deck, { front: "An easy sentence.", word: "easy", review: { box: 2, count: 2, lapses: 0 } });
  // 2か月前に3枚、先月に2枚、今月に1枚覚えた → 累計は 3 → 5 → 6
  for (const [ago, n] of [[2, 3], [1, 2], [0, 1]]) {
    for (let i = 0; i < n; i++) {
      await db().query(
        "INSERT INTO review_logs (deck_id, remembered, prev_box, reviewed_at) VALUES ($1, true, 2, CASE WHEN $2::int = 0 THEN now() ELSE date_trunc('month', now()) - make_interval(months => $2::int) + interval '10 days' END)",
        [deck, ago]
      );
    }
  }
  await loginAs(context, me);
  await page.goto("/stats");
  await expect(page.getByText("これまでに覚えたカード（3回続けて「覚えている」）: 6 枚・今月 1 枚")).toBeVisible();
  await expect(page.getByRole("heading", { name: "覚えた語の伸び" })).toBeVisible();
  await expect(page.getByText("次のレベルまで")).toBeVisible();
  await expect(page.getByRole("img", { name: "月ごとの、覚えたカードの累計" })).toBeVisible();
  await expect(page.getByRole("img", { name: "月ごとに覚えたカードの数" })).toBeVisible();
  await page.getByRole("heading", { name: "苦手な語" }).scrollIntoViewIfNeeded();
  await shot(page, testInfo, "1. 統計: 覚えたカードの累計と月ごとの数、次のレベルまでの進み具合");
  await page.getByRole("link", { name: "苦手なカードを学習する" }).click();
  await expect(page.locator(".study-front")).toContainText("A tricky sentence.");
  await expect(page.getByText("残り 1 枚")).toBeVisible();
  await shot(page, testInfo, "2. 苦手なカード（覚えていないを押したカード）だけが出る");
  await page.getByRole("button", { name: /答えを見る/ }).click();
  await page.getByRole("button", { name: /覚えている/ }).click();
  await page.getByRole("link", { name: "統計に戻る" }).click();
  await expect(page).toHaveURL(/\/stats$/);
});

test("UI-42 設定から、カードを CSV と Anki 用に書き出せる。復習の間隔の決め方とお知らせの案内が出る", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "Export me" });
  await createCard(deck, { front: "Please export this sentence.", word: "export" });
  await createCard(await createDeck(other.id, { name: "Not mine" }), { front: "Secret sentence." });
  await loginAs(context, me);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "復習の間隔" })).toBeVisible();
  await expect(page.getByLabel(/決まった間隔/)).toBeChecked();
  await page.getByLabel(/カードごとに合わせる/).check();
  await page.getByRole("button", { name: "決め方を保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();
  await expect(page.getByRole("heading", { name: "ホーム画面に追加・毎日のお知らせ" })).toBeVisible();
  await page.getByRole("heading", { name: "カードの書き出し" }).scrollIntoViewIfNeeded();
  await shot(page, testInfo, "1. 設定: 復習の間隔・お知らせ・カードの書き出し");

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "CSV（表計算ソフト用）" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^flashcards-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await (await import("node:fs/promises")).readFile(await download.path(), "utf8");
  expect(csv).toContain("Please export this sentence.");
  expect(csv).not.toContain("Secret sentence.");
  const anki = await page.request.get("/api/export?format=anki");
  expect(await anki.text()).toContain("<b>export</b>");

  // ホーム画面に追加（PWA）の情報は、ログインしていなくても読める
  const manifest = await page.request.get("/manifest.webmanifest");
  expect((await manifest.json()).name).toBe("イマージョン単語帳");
  expect((await page.request.get("/pwa-icon/192")).headers()["content-type"]).toBe("image/png");
});

test("UI-43 みんなの単語帳を「レベルに合う順」と「新しい順」で並べ替えられる", async ({ page, context }, testInfo) => {
  const easy = await createDeck(other.id, { name: "Easy video", transcript: "0:00 I like this song.\n0:03 We go home now." });
  const fit = await createDeck(other.id, { name: "Fit video", transcript: "0:00 I was skeptical about it.\n0:03 She felt very melancholy today." });
  await db().query("UPDATE decks SET published_at = now() - interval '1 day' WHERE id = $1", [fit]);
  await db().query("UPDATE decks SET published_at = now() WHERE id = $1", [easy]);
  await createCard(easy, { front: "I like this song." });
  await createCard(fit, { front: "I was skeptical about it." });
  await db().query("UPDATE users SET display_name = 'Other' WHERE id = $1", [other.id]);
  await loginAs(context, me);
  await page.goto("/shared");
  const names = () => page.locator(".shared-decks .deck-name").allTextContents();
  expect(await names()).toEqual(["Fit video", "Easy video"]);
  await expect(page.getByText("知らない語が1つの文 100%")).toBeVisible();
  await shot(page, testInfo, "1. レベルに合う順: 知らない語が1つの文が多い単語帳が上");
  await page.getByRole("link", { name: "新しい順" }).click();
  await expect(page).toHaveURL(/sort=new/);
  expect(await names()).toEqual(["Easy video", "Fit video"]);
});

test("UI-44 設定のアカウントのタブから退会すると、ログインの画面に戻り、もうログインできない", async ({ page, context }, testInfo) => {
  await createDeck(me.id, { name: "My deck" });
  await loginAs(context, me);
  await page.goto("/settings?tab=account");
  await expect(page.getByRole("heading", { name: "退会（アカウントの削除）" })).toBeVisible();
  await expect(page.getByText("6か月（180日）使わなかったアカウントは、自動で削除します", { exact: false })).toBeVisible();
  const form = page.locator("form.delete-account");
  await form.getByLabel("今のパスワード").fill("wrong-password");
  await form.getByLabel("元に戻せないことを確かめました", { exact: false }).check();
  await form.getByRole("button", { name: "アカウントを削除する" }).click();
  await expect(form.getByRole("alert")).toHaveText("パスワードが違います");
  await form.scrollIntoViewIfNeeded();
  await shot(page, testInfo, "1. 退会の欄（パスワードがちがうとき）");
  // 送ったあとは、入力欄とチェックが空に戻る（React のフォーム）。入れ直す
  await form.getByLabel("今のパスワード").fill(PASSWORD);
  await form.getByLabel("元に戻せないことを確かめました", { exact: false }).check();
  await form.getByRole("button", { name: "アカウントを削除する" }).click();
  await expect(page).toHaveURL(/\/login\?deleted=1/);
  await expect(page.getByRole("status")).toContainText("アカウントを削除しました");
  await shot(page, testInfo, "2. 削除したあとの、ログインの画面");
  const { rows } = await db().query("SELECT count(*)::int AS n FROM users WHERE id = $1", [me.id]);
  expect(rows[0].n).toBe(0);
  await page.getByLabel("ID").fill(me.username);
  await page.getByLabel("パスワード").fill(PASSWORD);
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
  await expect(page.locator("form .error")).toHaveText("ID かパスワードが違います");
});

test("UI-45 スマートフォンの幅で単語帳の一覧を開いても、行が右にはみ出さず、枚数まで見える", async ({ browser }, testInfo) => {
  const deck = await createDeck(me.id, { name: "小さな台所の朝ごはん", transcript: TRANSCRIPT });
  await createCard(deck, { front: "I was skeptical about the whole plan at first.", word: "skeptical" });
  await createDeck(me.id, { name: "Averyveryveryveryveryveryverylongnamewithoutanyspaces" });
  for (const width of [390, 320]) {
    const context = await browser.newContext({ baseURL: "http://localhost:3200", locale: "ja-JP", viewport: { width, height: 700 }, hasTouch: true, isMobile: true });
    await loginAs(context, me);
    const page = await context.newPage();
    await page.goto("/");
    const row = page.locator("ul.decks > li").filter({ hasText: "小さな台所の朝ごはん" });
    await expect(row.getByText(/理解度/)).toBeVisible();
    const box = (sel) => row.locator(sel).boundingBox();
    // 画面の幅より広い中身がない（あると、スマートフォンでは全体が縮んで表示されるか、右が切れる）
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // 理解度の文字と枚数が重ならない
    const [label, count] = [await box(".deck-progress-label"), await box(".deck-count")];
    expect(label.x + label.width).toBeLessThanOrEqual(count.x);
    expect(count.x + count.width).toBeLessThanOrEqual(width);
    await shot(page, testInfo, `幅 ${width}px: 行が画面の中に収まり、枚数まで見える`);
    await context.close();
  }
});

test("UI-46 管理のグラフ（30日）: 日付の数字がある日とない日で、棒の下の位置がそろっている", async ({ page, context }, testInfo) => {
  const admin = await createUser("admin");
  const deck = await createDeck(me.id, { name: "Deck" });
  for (let d = 0; d < 12; d++) {
    await db().query(
      "INSERT INTO review_logs (deck_id, remembered, prev_box, reviewed_at) VALUES ($1, true, 1, now() - make_interval(days => $2))",
      [deck, d]
    );
  }
  await loginAs(context, admin);
  for (const [name, url] of [["管理", "/admin"], ["利用者", `/admin/users/${me.id}`]]) {
    await page.goto(url);
    const cols = page.locator(".admin-chart .admin-col");
    await expect(cols).toHaveCount(12);
    const bottoms = await cols.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().bottom)));
    expect(new Set(bottoms).size, `${name}の棒の下の位置: ${bottoms.join(", ")}`).toBe(1);
    await shot(page, testInfo, `${name}: 棒の下の位置がそろっている`);
  }
});

test("UI-47 「AI に頼む」のあと同じ場所を続けて押しても、依頼は消えない。やめるときは、確かめてから取り消す（カードの解説・字幕の整え）", async ({ page, context }, testInfo) => {
  const deck = await createDeck(me.id, { name: "Friends S1", transcript: "0:05\nI was skeptical about the whole plan at first" });
  await createCard(deck, { front: "I was skeptical about it.", word: "skeptical" });
  await loginAs(context, me);
  await page.goto("/settings?tab=ai");
  await page.getByLabel(/単語帳・カードの内容が渡り/).check();
  await page.getByRole("button", { name: "API の鍵を作る" }).click();
  await expect(page.getByLabel("API の鍵")).toBeVisible();

  const panel = page.locator(".ai-request");
  const cases = [
    {
      name: "カードの解説",
      open: () => page.goto(`/decks/${deck}`),
      ask: "1 枚を AI に頼む",
      waiting: "AI 待ち 1 枚",
      pending: "SELECT count(*)::int AS n FROM card_ai_requests WHERE done_at IS NULL",
    },
    {
      name: "字幕の整え",
      open: async () => {
        await page.goto(`/decks/${deck}/import`);
        await page.getByRole("button", { name: "文を探す" }).click();
      },
      ask: "字幕の整えを AI に頼む",
      waiting: "AI 待ち（1 回分のうち 0 回分が済み）",
      pending: null,
    },
  ];
  for (const c of cases) {
    await c.open();
    const ask = panel.getByRole("button", { name: c.ask });
    await expect(ask).toBeVisible();
    await ask.scrollIntoViewIfNeeded();
    await ask.click();
    await expect(panel.getByText(c.waiting)).toBeVisible();
    // 入れ替わって出たボタンを、続けて2回押す（頼むボタンを押しすぎたとき）
    const cancel = panel.getByRole("button", { name: "頼むのをやめる" });
    await expect(cancel).toBeEnabled();
    const box = await cancel.boundingBox();
    const at = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(...at);
    await page.mouse.click(...at);
    await page.waitForTimeout(500);
    await expect(panel.getByText(c.waiting)).toBeVisible();
    if (c.pending) expect((await db().query(c.pending)).rows[0].n).toBe(1);

    // 「このまま待つ」で元に戻る。「依頼を取り消す」で、はじめて消える
    if (await cancel.isVisible()) await cancel.click();
    await shot(page, testInfo, `${c.name}: やめる前に確かめる`);
    await panel.getByRole("button", { name: "このまま待つ" }).click();
    await expect(panel.getByText(c.waiting)).toBeVisible();
    await cancel.click();
    await panel.getByRole("button", { name: "依頼を取り消す" }).click();
    await expect(panel.getByText(c.waiting)).toHaveCount(0);
    await expect(ask).toBeVisible();
    if (c.pending) expect((await db().query(c.pending)).rows[0].n).toBe(0);
  }
});

test("UI-48 文を200個より多く選んで登録すると、200個までと知らせる。OK を押すと、上から200個を登録する（ちょうど200個なら知らせない）", async ({ page, context }, testInfo) => {
  // 知らない語が1つずつ入った文を、n 個つくる
  const az = "abcdefghijklmnopqrstuvwxyz";
  const sentences = (n, head) =>
    Array.from({ length: n }, (_, i) => `I think this is a very ${head}${az[Math.floor(i / 26)]}${az[i % 26]}q day for us.`);
  const transcript = (list) => list.map((s, i) => `${Math.floor(i / 60)}:${String(i % 60).padStart(2, "0")}\n${s}`).join("\n");
  const fronts = async (deck) =>
    (await db().query("SELECT front FROM cards WHERE deck_id = $1 ORDER BY id", [deck])).rows.map((r) => r.front);
  await loginAs(context, me);

  const many = sentences(235, "zorb");
  const deck = await createDeck(me.id, { name: "長い動画", transcript: transcript(many) });
  await page.goto(`/decks/${deck}/import`);
  await page.getByRole("button", { name: "すべて選ぶ（235 文）" }).click();
  const register = page.getByRole("button", { name: "選んだ 235 文をカードに登録" });
  await register.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("235 個選んでいますが、登録されるのは 200 個までです。")).toBeVisible();
  await expect(dialog.getByRole("button")).toHaveText(["OK"]);
  expect(await fronts(deck)).toEqual([]);
  await shot(page, testInfo, "1. 200個までと知らせる。まだ登録していない");

  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(page).toHaveURL(new RegExp(`/decks/${deck}$`));
  expect(await fronts(deck)).toEqual(many.slice(0, 200));
  await shot(page, testInfo, "2. OK を押すと、上から200個が登録される");

  const just = await createDeck(me.id, { name: "ちょうど200個", transcript: transcript(sentences(200, "blim")) });
  await page.goto(`/decks/${just}/import`);
  await page.getByRole("button", { name: "すべて選ぶ（200 文）" }).click();
  await page.getByRole("button", { name: "選んだ 200 文をカードに登録" }).click();
  await expect(page).toHaveURL(new RegExp(`/decks/${just}$`));
  expect(await fronts(just)).toHaveLength(200);
});
