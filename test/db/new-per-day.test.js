import { beforeEach, describe, expect, test } from "vitest";
import { recordReview, undoReview } from "@/app/decks/[id]/study/actions";
import { saveNewPerDay } from "@/app/settings/actions";
import { pool } from "@/lib/db";
import { dueCardIds, dueCountsByDeck, getNewPerDay, newCardStatus } from "@/lib/due";
import { createCard, createDeck, createUser, formData, loginAs, resetDb } from "../helpers.js";

let me;
let deck;
beforeEach(async () => {
  await resetDb();
  me = await createUser();
  await loginAs(me);
  deck = await createDeck(me.id);
});

const addCards = async (deckId, n) => {
  const ids = [];
  for (let i = 0; i < n; i++) ids.push(await createCard(deckId, { front: `Card ${i}.` }));
  return ids;
};

describe("新しいカードの1日の上限", () => {
  test("NL-01 初めは単語帳ごとに 1日20枚。まだ学習していないカードは登録順に20枚だけ出す", async () => {
    const ids = await addCards(deck, 25);
    expect(await getNewPerDay(me.id)).toBe(20);
    expect(await dueCardIds(me.id, deck)).toEqual(ids.slice(0, 20));
    expect((await dueCountsByDeck(me.id)).get(deck)).toBe(20);
  });

  test("NL-02 今日新しく答えた枚数だけ減る。取り消すと戻る", async () => {
    const ids = await addCards(deck, 25);
    const r = await recordReview(ids[0], true);
    await recordReview(ids[1], false); // 覚えていない → 復習のカードとして今日また出る
    expect(await newCardStatus(me.id, deck)).toEqual({ limit: 20, left: 18, waiting: 5 });
    const due = await dueCardIds(me.id, deck);
    expect(due[0]).toBe(ids[1]);
    expect(due.slice(1)).toEqual(ids.slice(2, 20));
    await undoReview(r.logId);
    expect((await newCardStatus(me.id, deck)).left).toBe(19);
  });

  test("NL-03 期限が来た復習のカードは、上限に関係なく全部出す", async () => {
    const ids = await addCards(deck, 30);
    await pool.query("UPDATE cards SET review_due_at = now() - interval '1 day', review_count = 1 WHERE id = ANY($1)", [
      ids.slice(0, 25),
    ]);
    expect((await dueCardIds(me.id, deck)).length).toBe(25 + 5);
  });

  test("NL-04 昨日答えた新しいカードは、今日の数に入れない", async () => {
    const ids = await addCards(deck, 25);
    await recordReview(ids[0], true);
    await pool.query("UPDATE review_logs SET reviewed_at = now() - interval '1 day'");
    expect((await newCardStatus(me.id, deck)).left).toBe(20);
  });

  test("NL-05 設定で枚数を変えられる。上限なしにもできる。選べない値は保存しない", async () => {
    await addCards(deck, 40);
    expect(await saveNewPerDay(null, formData({ newPerDay: "5" }))).toEqual({ error: null, saved: true });
    expect((await dueCardIds(me.id, deck)).length).toBe(5);
    await saveNewPerDay(null, formData({ newPerDay: "none" }));
    expect(await getNewPerDay(me.id)).toBeNull();
    expect((await dueCardIds(me.id, deck)).length).toBe(40);
    expect((await saveNewPerDay(null, formData({ newPerDay: "7" }))).error).toBeTruthy();
    expect(await getNewPerDay(me.id)).toBeNull();
  });

  test("NL-06 上限は単語帳ごと。ほかの人の設定・答えは数に入らない", async () => {
    const other = await createUser({ username: "other" });
    const theirDeck = await createDeck(other.id);
    const theirs = await addCards(theirDeck, 3);
    await pool.query("INSERT INTO settings (user_id, level_key, vocab_size, new_per_day) VALUES ($1, 'eiken-2', 5000, 1)", [
      other.id,
    ]);
    const deck2 = await createDeck(me.id, { name: "Deck 2" });
    await addCards(deck, 25);
    await addCards(deck2, 25);
    const counts = await dueCountsByDeck(me.id);
    expect([counts.get(deck), counts.get(deck2), counts.has(theirDeck)]).toEqual([20, 20, false]);
    expect((await dueCardIds(other.id, theirDeck)).length).toBe(1);
    expect(await dueCardIds(me.id, theirDeck)).toEqual([]);
    expect(theirs.length).toBe(3);
  });
});
