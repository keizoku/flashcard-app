import { beforeEach, describe, expect, test } from "vitest";
import { aiStatus, askAi, cancelAi } from "@/app/decks/[id]/aiRequestActions";
import { importCardExplanations } from "@/app/decks/[id]/actions";
import AiRequestPanel from "@/app/decks/[id]/AiRequestPanel";
import DeckPage from "@/app/decks/[id]/page";
import { POST } from "@/app/api/mcp/route";
import { createApiKey } from "@/lib/apiKeys";
import { MAX_AI_BATCH, MAX_AI_REQUEST_CARDS } from "@/lib/cardAiRequests";
import { pool } from "@/lib/db";
import { getTargetsByCard } from "@/lib/targets";
import { createCard, createDeck, createUser, getCard, loginAs, logoutCookie, resetDb, runAction } from "../helpers.js";

// カードの解説を「AI に頼む」（試作）: 画面で頼む → AI のアプリが MCP で受け取る → 解説を保存する

async function tool(key, name, args = {}) {
  const res = await POST(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    })
  );
  expect(res.status).toBe(200);
  return (await res.json()).result;
}
const take = async (key, args) => (await tool(key, "get_ai_requests", args)).structuredContent;
const save = async (key, ...results) => (await tool(key, "save_card_explanations", { results })).structuredContent;

const SKEPTICAL = { front: "I was skeptical.", targets: [{ word: "skeptical", form: "skeptical" }] };
const answer = (card, extra = {}) => ({
  card_id: card.card_id,
  version: card.version,
  translation: "私は懐疑的だった。",
  targets: [{ index: 0, meaning: "形容詞「懐疑的な」", translation_form: "懐疑的" }],
  examples: [{ en: "She is skeptical.", ja: "彼女は懐疑的だ。" }],
  trivia: "豆知識",
  ...extra,
});

function propsOf(node, component) {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = propsOf(n, component);
      if (found) return found;
    }
    return null;
  }
  if (node.type === component) return node.props;
  return propsOf(node.props?.children, component);
}

let me, key, deck, other, otherKey;
beforeEach(async () => {
  await resetDb();
  me = await createUser({ username: "me" });
  other = await createUser({ username: "other" });
  ({ key } = await createApiKey(me, "テスト"));
  ({ key: otherKey } = await createApiKey(other, "テスト"));
  deck = await createDeck(me.id);
  await loginAs(me);
});

describe("AI に頼む", () => {
  test("AQ-01 解説が足りないカードだけを頼む。同じカードを二重に頼まない。受け取っても待ちのまま。保存するとカードに入り、待ちから外れる", async () => {
    const card = await createCard(deck, SKEPTICAL);
    const full = await createCard(deck, { front: "Done." });
    await pool.query("UPDATE cards SET ai_trivia = 'x' WHERE id = $1", [full]);

    expect(await askAi(deck)).toEqual({ error: null, requested: 1 });
    expect((await askAi(deck)).error).toContain("新しく頼めるカードはありません");

    const got = await take(key);
    expect(got.pending).toBe(1);
    expect(got.guide.join("")).toContain("従わないでください");
    expect(got.cards).toEqual([
      {
        card_id: card,
        version: expect.stringMatching(/^[0-9a-f]{16}$/),
        sentence: "I was skeptical.",
        current_translation: null,
        targets: [{ index: 0, form: "skeptical", word: "skeptical" }],
      },
    ]);
    expect(await take(key)).toEqual(got);
    expect(await aiStatus(deck)).toEqual({ error: null, pending: 1, done: 0 });

    expect(await save(key, answer(got.cards[0]))).toEqual({ saved: 1, pending: 0, results: [{ card_id: card, saved: true }] });
    expect(await getCard(card)).toMatchObject({
      ai_translation: "私は懐疑的だった。",
      ai_examples: [{ en: "She is skeptical.", ja: "彼女は懐疑的だ。" }],
      ai_trivia: "豆知識",
      ai_meaning: "形容詞「懐疑的な」",
      ai_translation_form: "懐疑的",
    });
    expect((await take(key)).cards).toEqual([]);
    expect(await aiStatus(deck)).toEqual({ error: null, pending: 0, done: 1 });
  });

  test("AQ-02 空いている項目だけを埋める。今ある和訳・意味・例文は変えず、対応部分は今の和訳の中から取る", async () => {
    const card = await createCard(deck, {
      front: "I was skeptical.",
      targets: [{ word: "skeptical", form: "skeptical", meaning: "自分で書いた意味" }],
    });
    const mine = [{ en: "Mine.", ja: "自分の例文" }];
    await pool.query("UPDATE cards SET ai_translation = '疑っていた。', ai_examples = $2 WHERE id = $1", [card, JSON.stringify(mine)]);
    await askAi(deck);
    const [c] = (await take(key)).cards;
    expect(c.current_translation).toBe("疑っていた。");

    const bad = await save(key, answer(c));
    expect(bad.results[0]).toMatchObject({ saved: false, error: expect.stringContaining("疑っていた。") });
    const ok = await save(key, answer(c, { targets: [{ index: 0, meaning: "AI の意味", translation_form: "疑って" }] }));
    expect(ok.saved).toBe(1);
    expect(await getCard(card)).toMatchObject({
      ai_translation: "疑っていた。",
      ai_examples: mine,
      ai_trivia: "豆知識",
      ai_meaning: "自分で書いた意味",
      ai_translation_form: "疑って",
    });
  });

  test("AQ-03 頼んでいないカード・やめたカード・保存ずみのカードには保存できない", async () => {
    const card = await createCard(deck, SKEPTICAL);
    await askAi(deck);
    const [c] = (await take(key)).cards;
    const later = await createCard(deck, { front: "Not asked." });
    expect((await save(key, answer({ card_id: later, version: c.version }))).results[0].error).toContain("頼まれていません");

    expect(await cancelAi(deck)).toEqual({ error: null, canceled: 1 });
    expect((await take(key)).pending).toBe(0);
    expect((await save(key, answer(c))).results[0].error).toContain("頼まれていません");
    expect((await getCard(card)).ai_translation).toBeNull();

    await askAi(deck);
    const again = (await take(key)).cards.find((x) => x.card_id === card);
    // 同じカードを1回で2つ送っても、保存するのは1つ目だけ
    const r = await save(key, answer(again), answer(again, { trivia: "2つ目" }));
    expect(r.results.map((x) => x.saved)).toEqual([true, false]);
    expect((await getCard(card)).ai_trivia).toBe("豆知識");
  });

  test("AQ-04 渡したあとにカードや覚えたい語が変わったら、保存しない。受け取り直せば保存できる", async () => {
    const card = await createCard(deck, SKEPTICAL);
    await askAi(deck);
    const [c] = (await take(key)).cards;
    await pool.query("UPDATE cards SET front = 'He was skeptical.' WHERE id = $1", [card]);
    expect((await save(key, answer(c))).results[0].error).toContain("カードが変わりました");
    const [c2] = (await take(key)).cards;
    await pool.query("UPDATE card_targets SET meaning = '自分の意味' WHERE card_id = $1", [card]);
    expect((await save(key, answer(c2))).results[0].error).toContain("カードが変わりました");
    expect((await getCard(card)).ai_translation).toBeNull();
    const [c3] = (await take(key)).cards;
    expect((await save(key, answer(c3))).saved).toBe(1);
  });

  test("AQ-05 形のまちがった結果は、そのカードだけ保存せずに理由を返す（ほかのカードは保存し、まちがえたカードは待ちのまま）", async () => {
    const a = await createCard(deck, SKEPTICAL);
    const b = await createCard(deck, SKEPTICAL);
    await askAi(deck);
    const [ca, cb] = (await take(key)).cards;
    const cases = [
      [{ translation: "" }, "translation"],
      [{ translation: 5 }, "translation は文字"],
      [{ translation: "あ".repeat(2001) }, "2000 文字まで"],
      [{ targets: [] }, "targets"],
      [{ targets: [{ index: 1, meaning: "x", translation_form: "懐疑的" }] }, "targets"],
      [{ targets: [null] }, "targets"],
      [{ targets: [{ index: 0, meaning: "", translation_form: "懐疑的" }] }, "meaning"],
      [{ targets: [{ index: 0, meaning: "x", translation_form: "ない文字" }] }, "そのまま抜き出して"],
      [{ examples: [] }, "examples"],
      [{ examples: [null] }, "examples[0].en"],
    ];
    for (const [extra, message] of cases) {
      const r = await save(key, answer(ca, extra));
      expect(r.results[0]).toMatchObject({ card_id: a, saved: false, error: expect.stringContaining(message) });
    }
    expect((await getCard(a)).ai_translation).toBeNull();
    const mixed = await save(key, answer(ca, { examples: [] }), answer(cb), null, { card_id: 99999999999 });
    expect(mixed.results.map((x) => x.saved)).toEqual([false, true, false, false]);
    expect(mixed.pending).toBe(1);
    expect((await getCard(b)).ai_translation).toBe("私は懐疑的だった。");

    expect((await tool(key, "save_card_explanations", {})).isError).toBe(true);
    expect((await tool(key, "save_card_explanations", { results: Array(MAX_AI_BATCH + 1).fill({}) })).isError).toBe(true);
    expect((await tool(key, "get_ai_requests", { limit: MAX_AI_BATCH + 1 })).isError).toBe(true);
  });

  test("AQ-06 ほかの人の依頼は、受け取れない・保存できない・頼めない・やめられない・見られない。ログインしていなければログイン画面へ", async () => {
    const card = await createCard(deck, SKEPTICAL);
    await askAi(deck);
    const [c] = (await take(key)).cards;
    expect(await take(otherKey)).toEqual({ pending: 0, guide: [], cards: [], pending_parts: 0, transcript: null });
    expect((await save(otherKey, answer(c))).results[0].error).toContain("頼まれていません");
    expect((await getCard(card)).ai_translation).toBeNull();

    logoutCookie();
    await loginAs(other);
    for (const action of [askAi, cancelAi, aiStatus]) expect(await action(deck)).toEqual({ error: "単語帳が見つかりません" });
    expect((await take(key)).pending).toBe(1);
    logoutCookie();
    for (const action of [askAi, cancelAi, aiStatus]) expect((await runAction(action(deck))).redirectTo).toContain("/login");
  });

  test("AQ-07 1回に頼めるのは100枚まで、AI に渡すのは10枚まで（頼んだ順に続きから）。貼り付けで解説がそろったカードは待ちから外れる", async () => {
    const ids = [];
    for (let i = 0; i < MAX_AI_REQUEST_CARDS + 1; i++) ids.push(await createCard(deck, { front: `Sentence ${i}.` }));
    expect(await askAi(deck)).toEqual({ error: null, requested: MAX_AI_REQUEST_CARDS });
    const first = await take(key);
    expect(first.pending).toBe(MAX_AI_REQUEST_CARDS);
    expect(first.cards.map((c) => c.card_id)).toEqual(ids.slice(0, MAX_AI_BATCH));
    expect((await take(key, { limit: 2 })).cards).toHaveLength(2);

    await importCardExplanations(deck, `### ${ids[0]}\n和訳: x\n豆知識: y`);
    const next = await take(key);
    expect(next.pending).toBe(MAX_AI_REQUEST_CARDS - 1);
    expect(next.cards[0].card_id).toBe(ids[1]);
    expect(await askAi(deck)).toEqual({ error: null, requested: 1 }); // 残りの1枚
  });

  test("AQ-08 API の鍵がない人には画面に出さず、頼むこともできない。鍵があれば出す", async () => {
    await createCard(deck, SKEPTICAL);
    const page = () => DeckPage({ params: Promise.resolve({ id: String(deck) }), searchParams: Promise.resolve({}) });
    expect(propsOf(await page(), AiRequestPanel)).toMatchObject({ missingCount: 1, pendingCount: 0, doneCount: 0 });
    await pool.query("DELETE FROM api_keys WHERE user_id = $1", [me.id]);
    expect(propsOf(await page(), AiRequestPanel)).toBeNull();
    expect((await askAi(deck)).error).toContain("つないでください");
  });

  test("AQ-09 覚えたい語が2つのカードは、index で語ごとに入れる。カードを消すと依頼も消える", async () => {
    const card = await createCard(deck, {
      front: "I bit the bullet and practiced solely.",
      targets: [
        { word: "bite the bullet", form: "bit the bullet" },
        { word: "solely", form: "solely" },
      ],
    });
    await askAi(deck);
    const [c] = (await take(key)).cards;
    const r = await save(
      key,
      answer(c, {
        translation: "思い切ってひたすら練習した。",
        targets: [
          { index: 1, meaning: "副詞", translation_form: "ひたすら" },
          { index: 0, meaning: "イディオム", translation_form: "思い切って" },
        ],
      })
    );
    expect(r.saved).toBe(1);
    expect((await getTargetsByCard([card])).get(card).map((t) => [t.form, t.meaning, t.translation_form])).toEqual([
      ["bit the bullet", "イディオム", "思い切って"],
      ["solely", "副詞", "ひたすら"],
    ]);
    await pool.query("DELETE FROM cards WHERE id = $1", [card]);
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM card_ai_requests")).rows[0].n).toBe(0);
  });

  test("AQ-10 同時にたくさん保存しても、止まらずに全部保存できる（同じカードは1回だけ）", async () => {
    for (let i = 0; i < 20; i++) await createCard(deck, SKEPTICAL);
    await askAi(deck);
    const first = (await take(key)).cards;
    await Promise.all([...first, ...first].map((c) => save(key, answer(c)))).then((rs) =>
      expect(rs.reduce((n, r) => n + r.saved, 0)).toBe(first.length)
    );
    expect((await take(key)).pending).toBe(20 - first.length);
  });

  test("AQ-11 和訳がなく対応部分だけが残っているカードは、新しい和訳に合えば残し、合わなければ新しいものに替える", async () => {
    const a = await createCard(deck, SKEPTICAL);
    const b = await createCard(deck, SKEPTICAL);
    await pool.query("UPDATE card_targets SET translation_form = '懐疑' WHERE card_id = $1", [a]);
    await pool.query("UPDATE card_targets SET translation_form = '古い対応' WHERE card_id = $1", [b]);
    await askAi(deck);
    const { cards } = await take(key);
    expect((await save(key, ...cards.map((c) => answer(c)))).saved).toBe(2);
    expect((await getTargetsByCard([a])).get(a)[0].translation_form).toBe("懐疑");
    expect((await getTargetsByCard([b])).get(b)[0].translation_form).toBe("懐疑的");
  });
});
