import { beforeEach, describe, expect, test } from "vitest";
import { recordReview } from "@/app/decks/[id]/study/actions";
import { pool } from "@/lib/db";
import { learnedByMonth, nextBandProgress } from "@/lib/growth";
import { lemmasInRank } from "@/lib/vocab";
import { createCard, createDeck, createUser, loginAs, resetDb } from "../helpers.js";

let me;
beforeEach(async () => {
  await resetDb();
  me = await createUser();
  await loginAs(me);
});

describe("覚えた語の伸び", () => {
  test("GR-01 3回続けて「覚えている」で、その月の「覚えた」に1枚入る。12か月分を古い順に、合計も出す", async () => {
    const deck = await createDeck(me.id);
    const card = await createCard(deck);
    const other = await createCard(deck, { front: "Two." });
    for (let i = 0; i < 3; i++) await recordReview(card, true);
    await recordReview(other, true);
    // 3か月前に覚えたカードも1枚
    await pool.query(
      "INSERT INTO review_logs (card_id, deck_id, remembered, prev_box, reviewed_at) VALUES ($1, $2, true, 2, now() - interval '3 months')",
      [other, deck]
    );
    const months = await learnedByMonth(me.id);
    expect(months).toHaveLength(12);
    expect(months.at(-1)).toMatchObject({ learned: 1, total: 2 });
    expect(months.at(-4)).toMatchObject({ learned: 1, total: 1 });
    expect(months[0].month < months.at(-1).month).toBe(true);
  });

  test("GR-02 ほかの人の記録は数えない", async () => {
    const other = await createUser({ username: "other" });
    const deck = await createDeck(other.id);
    await pool.query("INSERT INTO review_logs (card_id, deck_id, remembered, prev_box) VALUES (NULL, $1, true, 2)", [deck]);
    expect((await learnedByMonth(me.id)).at(-1).total).toBe(0);
    expect((await learnedByMonth(other.id)).at(-1).total).toBe(1);
  });

  test("GR-03 1つ上のレベルの段のうち、知っている語の数", async () => {
    const [w1, w2] = lemmasInRank(5001, 8000);
    await pool.query("INSERT INTO known_words (user_id, word) VALUES ($1, $2), ($1, $3), ($1, 'the')", [me.id, w1, w2]);
    const p = await nextBandProgress(me.id, { levelKey: "eiken-2", vocabSize: 5000 });
    expect(p.known).toBe(2);
    expect(p.size).toBe(lemmasInRank(5001, 8000).length);
    expect(p.label).toContain("英検準1級");
  });
});
