import { beforeEach, describe, expect, test } from "vitest";
import { createApiKeyAction, deleteApiKeyAction } from "@/app/account/actions";
import { DELETE, GET, POST } from "@/app/api/mcp/route";
import {
  authenticateApiKey,
  createApiKey,
  listApiKeys,
  MAX_API_KEYS,
  RATE_LIMIT_PER_MINUTE,
} from "@/lib/apiKeys";
import { pool } from "@/lib/db";
import { PROTOCOL_VERSIONS } from "@/lib/mcp";
import { createCard, createDeck, createUser, formData, loginAs, resetDb, runAction } from "../helpers.js";

// API の鍵と、AI のアプリ（MCP のクライアント）の窓口 /api/mcp（段階1: 読む、段階2: 記憶テストの結果を書く）
beforeEach(async () => {
  await resetDb();
});

let nextId = 1;
const rpc = (method, params) => ({ jsonrpc: "2.0", id: nextId++, method, ...(params ? { params } : {}) });

function call(body, key, { raw = false } = {}) {
  const headers = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${key}`;
  return POST(
    new Request("http://localhost:3000/api/mcp", { method: "POST", headers, body: raw ? body : JSON.stringify(body) })
  );
}

async function tool(key, name, args = {}) {
  const res = await call(rpc("tools/call", { name, arguments: args }), key);
  expect(res.status).toBe(200);
  return (await res.json()).result;
}

async function userWithKey(username = "alice") {
  const user = await createUser({ username });
  const { key } = await createApiKey(user, "テスト");
  return { user, key };
}

describe("API の鍵", () => {
  test("AK-01 鍵は fck_ で始まり、DB には鍵そのものを保存しない（ハッシュと先頭の数文字だけ）", async () => {
    const user = await createUser();
    const { key } = await createApiKey(user, "Claude");
    expect(key).toMatch(/^fck_[A-Za-z0-9_-]{40,}$/);
    const { rows } = await pool.query("SELECT * FROM api_keys");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).not.toContain(key);
    expect(rows[0].key_prefix).toBe(key.slice(0, 8));
    expect(rows[0].name).toBe("Claude");
  });

  test("AK-02 1人5個まで。名前が空なら「AI のアプリ」、長い名前は切る", async () => {
    const user = await createUser();
    for (let i = 0; i < MAX_API_KEYS; i++) expect((await createApiKey(user, i === 0 ? "  " : "x".repeat(50))).key).toBeTruthy();
    expect((await createApiKey(user, "もう1つ")).error).toContain(`${MAX_API_KEYS} 個まで`);
    const list = await listApiKeys(user.id);
    expect(list).toHaveLength(MAX_API_KEYS);
    expect(list[0].name).toBe("AI のアプリ");
    expect(list[1].name).toHaveLength(30);
  });

  test("AK-03 おためし中の人は鍵を作れない", async () => {
    const user = await createUser({ username: "guest-1" });
    await pool.query("UPDATE users SET guest_expires_at = now() + interval '1 day' WHERE id = $1", [user.id]);
    expect((await createApiKey({ ...user, guestExpiresAt: new Date() }, "x")).error).toContain("おためし");
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM api_keys")).rows[0].n).toBe(0);
  });

  test("AK-04 一覧には自分の鍵だけが出る。ほかの人の鍵は消せない", async () => {
    const a = await userWithKey("alice");
    const b = await userWithKey("bobby");
    const [bKey] = await listApiKeys(b.user.id);
    expect((await listApiKeys(a.user.id)).map((k) => k.id)).not.toContain(bKey.id);
    expect(JSON.stringify(await listApiKeys(a.user.id))).not.toContain(a.key);

    await loginAs(a.user);
    expect((await deleteApiKeyAction(bKey.id)).error).toBe("見つかりません");
    expect(await authenticateApiKey(`Bearer ${b.key}`)).not.toBeNull();
  });

  test("AK-05 消した鍵は、すぐに使えなくなる", async () => {
    const { user, key } = await userWithKey();
    const [k] = await listApiKeys(user.id);
    await loginAs(user);
    expect((await deleteApiKeyAction(k.id)).error).toBeNull();
    expect(await authenticateApiKey(`Bearer ${key}`)).toBeNull();
    expect((await call(rpc("tools/list"), key)).status).toBe(401);
  });

  test("AK-06 鍵がない・形がちがう・知らない鍵は通さない。使うと「最後に使った日時」が入る", async () => {
    const { user, key } = await userWithKey();
    for (const h of [null, "", key, `Basic ${key}`, "Bearer fck_nope", "Bearer abc", `Bearer ${key}x`]) {
      expect(await authenticateApiKey(h)).toBeNull();
    }
    const auth = await authenticateApiKey(`Bearer ${key}`);
    expect(auth.user.id).toBe(user.id);
    expect((await listApiKeys(user.id))[0].lastUsedAt).not.toBeNull();
  });

  test("AK-07 今の利用規約に同意していない人・期限の過ぎたおためしユーザーの鍵は使えない", async () => {
    const { user, key } = await userWithKey();
    await pool.query("UPDATE users SET terms_version = NULL WHERE id = $1", [user.id]);
    expect(await authenticateApiKey(`Bearer ${key}`)).toBeNull();
    await pool.query("UPDATE users SET terms_version = 2, guest_expires_at = now() - interval '1 minute' WHERE id = $1", [user.id]);
    expect(await authenticateApiKey(`Bearer ${key}`)).toBeNull();
  });

  test("AK-08 アカウントの画面で作るときは、AI のアプリに内容が渡ることの確認のチェックが要る。鍵はそのとき一度だけ返す", async () => {
    const user = await createUser();
    await loginAs(user);
    const ng = await createApiKeyAction(null, formData({ name: "Claude" }));
    expect(ng.error).toContain("チェック");
    expect(ng.key).toBeNull();
    const ok = await createApiKeyAction(null, formData({ name: "Claude", understand: "on" }));
    expect(ok.error).toBeNull();
    expect(ok.key).toMatch(/^fck_/);
    expect((await authenticateApiKey(`Bearer ${ok.key}`)).user.id).toBe(user.id);
  });

  test("AK-09 ログインしていなければ、鍵を作る・消す操作はログイン画面へ", async () => {
    const r1 = await runAction(createApiKeyAction(null, formData({ understand: "on" })));
    expect(r1.redirectTo).toContain("/login");
    const r2 = await runAction(deleteApiKeyAction(1));
    expect(r2.redirectTo).toContain("/login");
  });
});

describe("/api/mcp の窓口", () => {
  test("MC-01 鍵がなければ 401 と WWW-Authenticate を返す", async () => {
    const res = await call(rpc("tools/list"));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
    expect((await res.json()).error.code).toBe(-32001);
  });

  test("MC-02 initialize: クライアントの言った版で答える。知らない版なら一番新しい版。読み上げ方の説明も渡す", async () => {
    const { key } = await userWithKey();
    let body = await (await call(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }), key)).json();
    expect(body.result.protocolVersion).toBe("2025-06-18");
    expect(body.result.capabilities.tools).toBeTruthy();
    expect(body.result.serverInfo.name).toBe("flashcard");
    expect(body.result.instructions).toContain("読み上げ");
    body = await (await call(rpc("initialize", { protocolVersion: "1999-01-01" }), key)).json();
    expect(body.result.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
  });

  test("MC-03 tools/list: 読む4つ（readOnlyHint）と、書く5つ（記憶テストの結果・頼まれた解説・頼まれた字幕の整え・単語帳の字幕）のツールを返す。ping にも答える", async () => {
    const { key } = await userWithKey();
    const body = await (await call(rpc("tools/list"), key)).json();
    expect(body.result.tools.map((t) => t.name)).toEqual(["list_decks", "get_due_cards", "get_deck_cards", "get_ai_requests", "record_review", "undo_review", "save_card_explanations", "save_transcript_sentences", "save_deck_transcript"]);
    expect(body.result.tools.map((t) => t.annotations.readOnlyHint)).toEqual([true, true, true, true, false, false, false, false, false]);
    expect((await (await call(rpc("ping"), key)).json()).result).toEqual({});
  });

  test("MC-04 通知（id なし）には 202 で中身なし。GET・DELETE は 405", async () => {
    const { key } = await userWithKey();
    const res = await call({ jsonrpc: "2.0", method: "notifications/initialized" }, key);
    expect(res.status).toBe(202);
    expect(await res.text()).toBe("");
    expect(GET().status).toBe(405);
    expect(DELETE().status).toBe(405);
  });

  test("MC-05 JSON として読めない → -32700、形がちがう → -32600、知らないメソッド → -32601、知らないツール → -32602、大きすぎる → 413", async () => {
    const { key } = await userWithKey();
    let res = await call("{oops", key, { raw: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32700);
    expect((await (await call({ id: 1, method: "ping" }, key)).json()).error.code).toBe(-32600);
    expect((await (await call(rpc("resources/list"), key)).json()).error.code).toBe(-32601);
    expect((await (await call(rpc("tools/call", { name: "delete_everything" }), key)).json()).error.code).toBe(-32602);
    expect((await (await call(rpc("tools/call", { name: "constructor" }), key)).json()).error.code).toBe(-32602);
    res = await call(JSON.stringify({ x: "a".repeat(100_001) }), key, { raw: true });
    expect(res.status).toBe(413);
  });

  test("MC-06 まとめて送ったら（配列）、まとめて答える（通知の分は答えない）", async () => {
    const { key } = await userWithKey();
    const body = await (await call([rpc("ping"), { jsonrpc: "2.0", method: "notifications/initialized" }, rpc("tools/list")], key)).json();
    expect(body).toHaveLength(2);
    expect(body[1].result.tools).toHaveLength(9);
  });

  test("MC-07 1つの鍵で、1分に60回まで。こえたら 429。ほかの人の鍵には響かない", async () => {
    const a = await userWithKey("alice");
    const b = await userWithKey("bobby");
    const [k] = await listApiKeys(a.user.id);
    await pool.query("INSERT INTO api_rate (key_id, window_start, count) VALUES ($1, date_trunc('minute', now()), $2)", [
      k.id,
      RATE_LIMIT_PER_MINUTE,
    ]);
    const res = await call(rpc("ping"), a.key);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect((await call(rpc("ping"), b.key)).status).toBe(200);
  });
});

describe("MCP の読むツール", () => {
  async function setup() {
    const a = await userWithKey("alice");
    const deck = await createDeck(a.user.id, { name: "Friends S1", videoId: "abcdefghijk" });
    const due = await createCard(deck, { front: "I'm on a break.", targets: [{ word: "break", form: "break", meaning: "休み" }] });
    await pool.query("UPDATE cards SET ai_translation = '休憩中なの。', review_due_at = now() - interval '1 day', video_id = 'abcdefghijk', start_seconds = 42 WHERE id = $1", [due]);
    const later = await createCard(deck, { front: "See you later." });
    await pool.query("UPDATE cards SET review_due_at = now() + interval '3 days' WHERE id = $1", [later]);
    const fresh = await createCard(deck, { front: "How you doin'?" });
    const b = await userWithKey("bobby");
    const bDeck = await createDeck(b.user.id, { name: "Bob の単語帳" });
    await createCard(bDeck, { front: "Bob's secret sentence." });
    return { a, b, deck, bDeck, due, later, fresh };
  }

  test("MC-08 list_decks: 自分の単語帳だけ。カードの枚数と、今日学習する枚数を返す", async () => {
    const { a, deck } = await setup();
    const r = await tool(a.key, "list_decks");
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent.decks).toEqual([
      expect.objectContaining({ id: deck, name: "Friends S1", card_count: 3, due_count: 2, tags: [] }),
    ]);
    expect(r.content[0].text).not.toContain("Bob");
  });

  test("MC-09 get_due_cards: 期限の過ぎたカード→まだ学習していないカードの順。期限の来ていないカードは出さない。和訳・語句・動画の場所も渡す", async () => {
    const { a, due, fresh } = await setup();
    const { cards } = (await tool(a.key, "get_due_cards")).structuredContent;
    expect(cards.map((c) => c.id)).toEqual([due, fresh]);
    expect(cards[0]).toMatchObject({
      deck: "Friends S1",
      front: "I'm on a break.",
      translation: "休憩中なの。",
      targets: [{ word: "break", form: "break", meaning: "休み" }],
      video: "https://www.youtube.com/watch?v=abcdefghijk&t=42s",
      studied: true,
    });
    expect(cards[1].studied).toBe(false);
    expect((await tool(a.key, "get_due_cards", { limit: 1 })).structuredContent.cards).toHaveLength(1);
  });

  test("MC-10 get_deck_cards: 1冊のカードを作った順に、offset と limit で少しずつ", async () => {
    const { a, deck, due, later, fresh } = await setup();
    let r = (await tool(a.key, "get_deck_cards", { deck_id: deck })).structuredContent;
    expect(r.total).toBe(3);
    expect(r.cards.map((c) => c.id)).toEqual([due, later, fresh]);
    r = (await tool(a.key, "get_deck_cards", { deck_id: deck, offset: 1, limit: 1 })).structuredContent;
    expect(r.cards.map((c) => c.id)).toEqual([later]);
  });

  test("MC-11 ほかの人の単語帳は、ID を指定しても読めない（見つからない扱い）", async () => {
    const { a, b, bDeck } = await setup();
    for (const [name, args] of [["get_deck_cards", { deck_id: bDeck }], ["get_due_cards", { deck_id: bDeck }]]) {
      const r = await tool(a.key, name, args);
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toContain("見つかりません");
      expect(JSON.stringify(r)).not.toContain("secret");
    }
    expect(JSON.stringify(await tool(a.key, "get_due_cards"))).not.toContain("secret");
    // bobby の鍵なら、bobby の単語帳だけ
    const mine = (await tool(b.key, "list_decks")).structuredContent.decks;
    expect(mine.map((d) => d.id)).toEqual([bDeck]);
  });

  test("MC-12 引数がまちがっていたら、AI が直せるよう isError の結果で理由を返す", async () => {
    const { a, deck } = await setup();
    for (const args of [{}, { deck_id: "1" }, { deck_id: 0 }, { deck_id: deck, limit: 999 }, { deck_id: deck, offset: -1 }]) {
      const r = await tool(a.key, "get_deck_cards", args);
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/deck_id|limit|offset/);
    }
  });

  test("MC-13 読むツールは、カードや学習の記録を書き換えない", async () => {
    const { a, deck } = await setup();
    const before = (await pool.query("SELECT id, review_box, review_due_at FROM cards ORDER BY id")).rows;
    await tool(a.key, "list_decks");
    await tool(a.key, "get_due_cards");
    await tool(a.key, "get_deck_cards", { deck_id: deck });
    expect((await pool.query("SELECT id, review_box, review_due_at FROM cards ORDER BY id")).rows).toEqual(before);
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM review_logs")).rows[0].n).toBe(0);
  });
});

describe("記憶テストの結果を書く（段階2）", () => {
  async function writer(username = "alice") {
    const user = await createUser({ username });
    const { key } = await createApiKey(user, "Claude");
    const deck = await createDeck(user.id, { name: `${username} の単語帳` });
    const card = await createCard(deck, { front: `${username} sentence.` });
    return { user, key, deck, card };
  }
  const cardRow = async (id) =>
    (await pool.query("SELECT review_box, review_due_at, review_count, lapse_count, last_reviewed_at FROM cards WHERE id = $1", [id])).rows[0];
  const logCount = async () => (await pool.query("SELECT COUNT(*)::int AS n FROM review_logs")).rows[0].n;

  test("RW-01 鍵は一種類。どの鍵でも記録できる（前に作った鍵も）。作るときの確認に「クイズの結果を記録できる」と書いてある", async () => {
    const { key, card } = await writer();
    await pool.query("UPDATE api_keys SET created_at = now() - interval '30 days'");
    expect((await tool(key, "record_review", { card_id: card, remembered: true })).isError).toBeUndefined();
    const user = await createUser({ username: "carol" });
    await loginAs(user);
    expect((await createApiKeyAction(null, formData({ name: "x" }))).error).toContain("記録できる");
  });

  test("RW-02 record_review は、記憶テストで答えたのと同じに記録する（覚えていた → 段階が上がり1日後。覚えていない → 段階0ですぐ）", async () => {
    const { key, card } = await writer();
    const init = await (await call(rpc("initialize", { protocolVersion: "2025-06-18" }), key)).json();
    expect(init.result.instructions).toContain("確かめてから record_review");

    let r = await tool(key, "record_review", { card_id: card, remembered: true });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent).toMatchObject({ card_id: card, remembered: true, next_in_days: 1 });
    expect(r.structuredContent.log_id).toBeGreaterThan(0);
    let row = await cardRow(card);
    expect(row).toMatchObject({ review_box: 1, review_count: 1, lapse_count: 0 });
    expect(row.review_due_at.getTime()).toBeGreaterThan(Date.now());

    r = await tool(key, "record_review", { card_id: card, remembered: false });
    expect(r.structuredContent.next_in_days).toBe(0);
    row = await cardRow(card);
    expect(row).toMatchObject({ review_box: 0, review_count: 2, lapse_count: 1 });
    expect(await logCount()).toBe(2);
  });

  test("RW-03 undo_review で、記録する前の状態に戻る。同じ記録は二度は取り消せない", async () => {
    const { key, card } = await writer();
    const before = await cardRow(card);
    const { log_id } = (await tool(key, "record_review", { card_id: card, remembered: true })).structuredContent;
    expect((await tool(key, "undo_review", { log_id })).structuredContent).toEqual({ undone: true, log_id });
    expect(await cardRow(card)).toEqual(before);
    expect(await logCount()).toBe(0);
    const again = await tool(key, "undo_review", { log_id });
    expect(again.isError).toBe(true);
    expect(again.content[0].text).toContain("取り消せません");
  });

  test("RW-04 ほかの人のカードには記録できない。ほかの人の記録は取り消せない（どちらも中身は変わらない）", async () => {
    const a = await writer("alice");
    const b = await writer("bobby");
    const before = await cardRow(b.card);
    const r = await tool(a.key, "record_review", { card_id: b.card, remembered: false });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("見つかりません");
    expect(await cardRow(b.card)).toEqual(before);

    const { log_id } = (await tool(b.key, "record_review", { card_id: b.card, remembered: true })).structuredContent;
    const afterB = await cardRow(b.card);
    expect((await tool(a.key, "undo_review", { log_id })).isError).toBe(true);
    expect(await cardRow(b.card)).toEqual(afterB);
    expect(await logCount()).toBe(1);
  });

  test("RW-05 引数がまちがっていたら記録しない（card_id がない・文字、remembered が文字・ない、log_id がない）", async () => {
    const { key, card } = await writer();
    for (const args of [{ remembered: true }, { card_id: String(card), remembered: true }, { card_id: card, remembered: "true" }, { card_id: card }]) {
      expect((await tool(key, "record_review", args)).isError).toBe(true);
    }
    expect((await tool(key, "undo_review", {})).isError).toBe(true);
    expect(await logCount()).toBe(0);
  });

  test("RW-06 記録したカードは、今日のカード（get_due_cards）から外れる。統計の記録（review_logs）にも入る", async () => {
    const { key, card, deck } = await writer();
    expect((await tool(key, "get_due_cards")).structuredContent.cards.map((c) => c.id)).toEqual([card]);
    await tool(key, "record_review", { card_id: card, remembered: true });
    expect((await tool(key, "get_due_cards")).structuredContent.cards).toEqual([]);
    const { rows } = await pool.query("SELECT card_id, deck_id, remembered FROM review_logs");
    expect(rows).toEqual([{ card_id: card, deck_id: deck, remembered: true }]);
  });
});
