import { beforeEach, describe, expect, test } from "vitest";
import ImportPage from "@/app/decks/[id]/import/page";
import { aiCaptionRequestText } from "@/lib/aiCaptionRequest";
import { createApiKey } from "@/lib/apiKeys";
import { pool } from "@/lib/db";
import { CAPTION_HELP_COOKIE } from "@/lib/uiPrefs";
import { createDeck, createUser, loginAs, resetDb } from "../helpers.js";

// 字幕から例文を追加する画面の「YouTube の字幕をコピーする方法」（docs/features.md）
let me;
let deck;
beforeEach(async () => {
  await resetDb();
  me = await createUser({ username: "me" });
  await loginAs(me);
  deck = await createDeck(me.id, { name: "動画" });
});

const open = () => ImportPage({ params: Promise.resolve({ id: String(deck) }) });
function findProps(node, match) {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) return node.map((n) => findProps(n, match)).find(Boolean) ?? null;
  if (node.props && match(node.props)) return node.props;
  return findProps(node.props?.children, match);
}
const helpOf = (page) => findProps(page, (p) => "initialClosed" in p);

describe("字幕をコピーする方法", () => {
  test("CH-01 はじめは開いた状態で出す", async () => {
    expect(helpOf(await open())).toMatchObject({ initialClosed: false });
  });

  test("CH-02 「閉じる」を押したこと（Cookie）が残っていれば、1行だけの状態で出す", async () => {
    globalThis.testCookies.set(CAPTION_HELP_COOKIE, "closed");
    expect(helpOf(await open())).toMatchObject({ initialClosed: true });
    globalThis.testCookies.set(CAPTION_HELP_COOKIE, "something-else");
    expect(helpOf(await open())).toMatchObject({ initialClosed: false });
  });
});

// 「Claude に頼んで字幕を入れる」（AiCaptionHint）
describe("Claude に頼んで字幕を入れる", () => {
  const hintOf = (page) => findProps(page, (p) => "requestText" in p);

  test("CH-03 頼む文に、単語帳の名前・ID と、動画の URL（なければ「いま開いている動画」）を入れる", () => {
    expect(aiCaptionRequestText({ deckId: 7, deckName: "Friends S1", videoUrl: "https://www.youtube.com/watch?v=abcdefghijk" })).toBe(
      "YouTube の動画 https://www.youtube.com/watch?v=abcdefghijk の英語の字幕（文字起こし）を、フラッシュカードの単語帳「Friends S1」（ID: 7）に入れて、整えてください。"
    );
    expect(aiCaptionRequestText({ deckId: 7, deckName: "Friends S1", videoUrl: null })).toBe(
      "いま開いている YouTube の動画の英語の字幕（文字起こし）を、フラッシュカードの単語帳「Friends S1」（ID: 7）に入れて、整えてください。"
    );
  });

  test("CH-04 AI のアプリとつないでいるかを渡す。頼む文はこの単語帳のもの。おためし中は出さない", async () => {
    let hint = hintOf(await open());
    expect(hint.connected).toBe(false);
    expect(hint.requestText).toContain(`「動画」（ID: ${deck}）`);
    expect(hint.requestText).toContain("いま開いている");

    await pool.query("UPDATE decks SET video_id = 'abcdefghijk' WHERE id = $1", [deck]);
    await createApiKey(me, "Claude");
    hint = hintOf(await open());
    expect(hint.connected).toBe(true);
    expect(hint.requestText).toContain("watch?v=abcdefghijk");

    await pool.query("UPDATE users SET guest_expires_at = now() + interval '1 day' WHERE id = $1", [me.id]);
    expect(hintOf(await open())).toBeNull();
  });
});
