import { beforeEach, describe, expect, test } from "vitest";
import { GET } from "@/app/api/export/route";
import { pool } from "@/lib/db";
import { csvCell, toAnki } from "@/lib/exportCards";
import { createCard, createDeck, createUser, loginAs, logoutCookie, resetDb } from "../helpers.js";

let me;
beforeEach(async () => {
  await resetDb();
  me = await createUser();
  await loginAs(me);
});

const get = (format) => GET(new Request(`http://localhost/api/export?format=${format}`));

describe("カードの書き出し", () => {
  test("XP-01 CSV: 見出しと、カードの例文・和訳・覚えたい語・覚え具合が入る。BOM 付きの UTF-8", async () => {
    const deck = await createDeck(me.id, { name: "My deck" });
    const card = await createCard(deck, {
      front: 'He said "hello, world".',
      targets: [{ word: "hello", form: "hello", meaning: "こんにちは" }],
    });
    await pool.query("UPDATE cards SET ai_translation = '彼は言った' WHERE id = $1", [card]);
    const res = await get("csv");
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="flashcards-\d{4}-\d{2}-\d{2}\.csv"/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const [head, row] = new TextDecoder().decode(bytes).split("\r\n");
    expect(head.startsWith("単語帳,例文,和訳,覚えたい語")).toBe(true);
    expect(row).toContain('My deck,"He said ""hello, world"".",彼は言った,hello,hello: こんにちは');
    expect(row).toContain("未学習");
  });

  test("XP-02 CSV の値: 式として動く値の前に ' を付け、改行・カンマは \"\" で囲む", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(3)).toBe("3");
  });

  test("XP-03 Anki: タブ区切りで、表は覚えたい語を太字にした例文、裏は和訳と意味、3列目は単語帳の名前のタグ", () => {
    const text = toAnki([
      {
        front: "I <3 tea.\tReally.",
        ai_translation: "紅茶が好き",
        back: "メモ1\nメモ2",
        deck_name: "Tea time",
        targets: [{ word: "tea", form: "tea", meaning: "紅茶" }],
      },
    ]);
    const lines = text.trim().split("\n");
    expect(lines.slice(0, 3)).toEqual(["#separator:tab", "#html:true", "#tags column:3"]);
    expect(lines[3].split("\t")).toEqual(["I &lt;3 <b>tea</b>. Really.", "紅茶が好き<br><b>tea</b>: 紅茶<br>メモ1<br>メモ2", "Tea_time"]);
  });

  test("XP-04 自分のカードだけを書き出す。ログインしていなければ 401、形式がおかしければ 400", async () => {
    await createCard(await createDeck(me.id), { front: "Mine." });
    const other = await createUser({ username: "other" });
    await createCard(await createDeck(other.id), { front: "Theirs." });
    const text = await (await get("anki")).text();
    expect(text).toContain("Mine.");
    expect(text).not.toContain("Theirs.");
    expect((await get("pdf")).status).toBe(400);
    logoutCookie();
    expect((await get("csv")).status).toBe(401);
  });
});
