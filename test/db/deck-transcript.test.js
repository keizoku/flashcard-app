import { beforeEach, describe, expect, test } from "vitest";
import { POST } from "@/app/api/mcp/route";
import { createApiKey } from "@/lib/apiKeys";
import { pool } from "@/lib/db";
import { MAX_TRANSCRIPT_LENGTH } from "@/lib/transcript";
import { createDeck, createUser, resetDb } from "../helpers.js";

// AI のアプリが、YouTube の字幕を単語帳に入れる（MCP の save_deck_transcript）

async function call(key, args) {
  const res = await POST(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "save_deck_transcript", arguments: args } }),
    })
  );
  expect(res.status).toBe(200);
  return (await res.json()).result;
}
const deckRow = async (id) => (await pool.query("SELECT transcript, video_id, sentences FROM decks WHERE id = $1", [id])).rows[0];

// 「文字起こしを表示」の中身（日本語表示の YouTube を読んだときの形）
const PANEL = "0:00\n0 秒\nEvery morning I wake up at 6:59 a.m.\n0:04\n4 秒\nand head outside for a morning walk where I say hello to the cows.";
const MORE = "0:15\n15 秒\nAfter that I check my watch and head home for breakfast.";
const URL = "https://www.youtube.com/watch?v=VsqkTzOVP9U";

let me, other, key, otherKey, deck;
beforeEach(async () => {
  await resetDb();
  me = await createUser({ username: "me" });
  other = await createUser({ username: "other" });
  ({ key } = await createApiKey(me, "テスト"));
  ({ key: otherKey } = await createApiKey(other, "テスト"));
  deck = await createDeck(me.id);
});

describe("単語帳に字幕を入れる", () => {
  test("DT-01 字幕と動画の URL を入れると、貼り付けたときと同じ所に入る。行の数・語の数・時刻があるかを返す。同じ字幕をもう一度送っても変わらない", async () => {
    const r = await call(key, { deck_id: deck, transcript: PANEL, video_url: URL });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent).toEqual({
      deck_id: deck,
      mode: "set",
      segments: 2,
      words: 22,
      has_times: true,
      transcript_chars: PANEL.length,
      video_id: "VsqkTzOVP9U",
      tidy_parts: 0,
    });
    expect(await deckRow(deck)).toMatchObject({ transcript: PANEL, video_id: "VsqkTzOVP9U" });
    expect((await call(key, { deck_id: deck, transcript: `${PANEL}\n` })).isError).toBeUndefined();
  });

  test("DT-02 字幕の入っている単語帳: set では入れ替えない。append で続きを足す。replace で入れ替える（整えた文は使われなくなる）。別の動画は replace のときだけ", async () => {
    await call(key, { deck_id: deck, transcript: PANEL, video_url: URL });
    await pool.query("UPDATE decks SET sentences = '[]', sentences_hash = 'x' WHERE id = $1", [deck]);
    const set = await call(key, { deck_id: deck, transcript: MORE });
    expect(set.isError).toBe(true);
    expect(set.content[0].text).toContain("もう字幕が入っています");
    expect((await deckRow(deck)).transcript).toBe(PANEL);

    const appended = await call(key, { deck_id: deck, transcript: MORE, mode: "append" });
    expect(appended.structuredContent).toMatchObject({ mode: "append", segments: 3, video_id: "VsqkTzOVP9U" });
    expect((await deckRow(deck)).transcript).toBe(`${PANEL}\n${MORE}`);

    const otherVideo = "https://youtu.be/arj7oStGLkU";
    expect((await call(key, { deck_id: deck, transcript: MORE, video_url: otherVideo, mode: "append" })).content[0].text).toContain("別の動画");
    const replaced = await call(key, { deck_id: deck, transcript: MORE, video_url: otherVideo, mode: "replace" });
    expect(replaced.structuredContent).toMatchObject({ mode: "replace", segments: 1, video_id: "arj7oStGLkU" });
    expect(await deckRow(deck)).toMatchObject({ transcript: MORE, video_id: "arj7oStGLkU" });

    const empty = await createDeck(me.id);
    expect((await call(key, { deck_id: empty, transcript: MORE, mode: "append" })).content[0].text).toContain("set にしてください");
  });

  test("DT-03 日本語の字幕・英語のない文・空の字幕・形のちがう引数は入れない（理由を返す）。足していって全体の上限をこえる字幕も入れない", async () => {
    const cases = [
      [{ transcript: "0:12\n12 秒\n大学では 政治専攻だったので レポートを沢山 書かなければなりませんでした" }, "英語の字幕ではない"],
      [{ transcript: "0:00\n[Music]\n0:05\n♪ ♪" }, "英語が見つかりません"],
      [{ transcript: "   " }, "空です"],
      [{ transcript: 1 }, "transcript"],
      [{ transcript: PANEL, mode: "overwrite" }, "mode"],
      [{ transcript: PANEL, video_url: "https://example.com/x" }, "video_url"],
      [{ transcript: PANEL, tidy: "yes" }, "tidy"],
      [{ deck_id: "x", transcript: PANEL }, "deck_id"],
    ];
    for (const [args, message] of cases) {
      const r = await call(key, { deck_id: deck, ...args });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toContain(message);
    }
    expect((await deckRow(deck)).transcript).toBeNull();

    // 1回に送れる大きさには上限があるので、続きを足していって、全体の上限をこえたら足さない
    const chunk = `0:00\n${Array(12_000).fill("word").join(" ")}`;
    expect((await call(key, { deck_id: deck, transcript: chunk })).isError).toBeUndefined();
    // n 回分（あいだに改行）が上限に収まる間は足せる
    for (let n = 2; n * chunk.length + (n - 1) <= MAX_TRANSCRIPT_LENGTH; n++) {
      expect((await call(key, { deck_id: deck, transcript: chunk, mode: "append" })).isError).toBeUndefined();
    }
    const over = await call(key, { deck_id: deck, transcript: chunk, mode: "append" });
    expect(over.content[0].text).toContain("長すぎます");
    expect((await deckRow(deck)).transcript.length).toBeLessThanOrEqual(MAX_TRANSCRIPT_LENGTH);
  });

  test("DT-04 ほかの人の単語帳には入れられない。物語の単語帳にも入れない", async () => {
    const r = await call(otherKey, { deck_id: deck, transcript: PANEL, mode: "replace" });
    expect(r.content[0].text).toContain("見つかりません");
    expect((await deckRow(deck)).transcript).toBeNull();
    const story = await createDeck(me.id, { kind: "story" });
    expect((await call(key, { deck_id: story, transcript: PANEL })).content[0].text).toContain("物語");
  });

  test("DT-05 tidy を付けると、続けて字幕の整えを頼み、get_ai_requests でその字幕を受け取れる", async () => {
    const r = await call(key, { deck_id: deck, transcript: PANEL, tidy: true });
    expect(r.structuredContent.tidy_parts).toBe(1);
    const res = await POST(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_ai_requests", arguments: {} } }),
      })
    );
    const got = (await res.json()).result.structuredContent;
    expect(got.transcript).toMatchObject({ deck_id: deck, part: 0, parts: 1 });
    expect(got.transcript.segments[0]).toEqual({ start: 0, time: "0:00", text: "Every morning I wake up at 6:59 a.m." });
  });
});
