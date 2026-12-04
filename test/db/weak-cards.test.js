import { beforeEach, describe, expect, test } from "vitest";
import WeakStudyPage from "@/app/study/weak/page";
import { pool } from "@/lib/db";
import { getWeakCards } from "@/lib/weakCards";
import { createCard, createDeck, createUser, loginAs, resetDb } from "../helpers.js";

let me;
beforeEach(async () => {
  await resetDb();
  me = await createUser();
  await loginAs(me);
});

const setCard = (id, lapses, box) =>
  pool.query("UPDATE cards SET lapse_count = $2, review_box = $3, review_count = $2 + 1 WHERE id = $1", [id, lapses, box]);

describe("苦手なカードだけを学習する", () => {
  test("WK-01 単語帳をまたいで、「覚えていない」を押したカードを、まだ覚えていないもの→回数の多い順に集める", async () => {
    const a = await createDeck(me.id, { name: "A" });
    const b = await createDeck(me.id, { name: "B" });
    const once = await createCard(a, { front: "Once." });
    const many = await createCard(b, { front: "Many." });
    const learned = await createCard(a, { front: "Learned." });
    await createCard(a, { front: "Never." }); // 覚えていないを押したことがない
    await setCard(once, 1, 0);
    await setCard(many, 4, 1);
    await setCard(learned, 6, 4); // もう覚えたので後ろ
    expect((await getWeakCards(me.id)).map((c) => c.front)).toEqual(["Many.", "Once.", "Learned."]);
  });

  test("WK-02 ほかの人のカードは出さない", async () => {
    const other = await createUser({ username: "other" });
    const theirs = await createCard(await createDeck(other.id), { front: "Theirs." });
    await setCard(theirs, 3, 0);
    expect(await getWeakCards(me.id)).toEqual([]);
    expect((await getWeakCards(other.id)).map((c) => c.front)).toEqual(["Theirs."]);
  });

  test("WK-03 画面: 苦手なカードがなければ、その案内を出す", async () => {
    const textOf = (n) =>
      n == null || typeof n === "boolean" ? "" : typeof n !== "object" ? String(n) : Array.isArray(n) ? n.map(textOf).join("") : textOf(n.props?.children);
    expect(textOf(await WeakStudyPage())).toContain("苦手なカードはまだありません");
  });
});
