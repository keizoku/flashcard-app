import { beforeEach, describe, expect, test } from "vitest";
import { recordReview } from "@/app/decks/[id]/study/actions";
import { pool } from "@/lib/db";
import { countStreak, getStreak } from "@/lib/streak";
import { createCard, createDeck, createUser, loginAs, resetDb } from "../helpers.js";

describe("続けた日数（countStreak）", () => {
  const d = (s) => new Date(`${s}T00:00:00Z`);
  test("SK-01 今日まで3日続けて学習 → 3日。今日まだなら昨日までの日数", () => {
    expect(countStreak([d("2026-12-04"), d("2026-12-03"), d("2026-12-02")], d("2026-12-04"))).toEqual({
      days: 3,
      studiedToday: true,
    });
    expect(countStreak([d("2026-12-03"), d("2026-12-02")], d("2026-12-04"))).toEqual({ days: 2, studiedToday: false });
  });
  test("SK-02 1日あくと 0 から数え直す。月をまたいでも数える", () => {
    expect(countStreak([d("2026-12-02"), d("2026-12-01")], d("2026-12-04")).days).toBe(0);
    expect(countStreak([d("2026-12-01"), d("2026-11-30"), d("2026-11-29")], d("2026-12-01")).days).toBe(3);
    expect(countStreak([], d("2026-12-04"))).toEqual({ days: 0, studiedToday: false });
  });
});

describe("続けた日数と今日答えた数（getStreak）", () => {
  let me;
  beforeEach(async () => {
    await resetDb();
    me = await createUser();
    await loginAs(me);
  });

  test("SK-03 答えた日を朝4時区切りで数える。ほかの人の答えは入らない", async () => {
    const deck = await createDeck(me.id);
    const card = await createCard(deck);
    await recordReview(card, true);
    await recordReview(card, true);
    // 2日前と昨日も学習したことにする
    await pool.query(
      `INSERT INTO review_logs (card_id, deck_id, remembered, reviewed_at)
       VALUES ($1, $2, true, now() - interval '1 day'), ($1, $2, true, now() - interval '2 days')`,
      [card, deck]
    );
    const other = await createUser({ username: "other" });
    const theirDeck = await createDeck(other.id);
    await pool.query("INSERT INTO review_logs (card_id, deck_id, remembered) VALUES (NULL, $1, true)", [theirDeck]);

    expect(await getStreak(me.id)).toEqual({ days: 3, studiedToday: true, answeredToday: 2 });
    expect(await getStreak(other.id)).toEqual({ days: 1, studiedToday: true, answeredToday: 1 });
  });
});
