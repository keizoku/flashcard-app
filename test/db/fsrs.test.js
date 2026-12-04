import { beforeEach, describe, expect, test } from "vitest";
import { recordReview, undoReview } from "@/app/decks/[id]/study/actions";
import { saveScheduler } from "@/app/settings/actions";
import { pool } from "@/lib/db";
import { nextFsrs, retrievability, W } from "@/lib/fsrs";
import { getScheduler } from "@/lib/settings";
import { createCard, createDeck, createUser, formData, getCard, loginAs, resetDb } from "../helpers.js";

describe("FSRS の計算", () => {
  test("FS-01 初めての答え: 覚えている → 安定度 W[2]（約4日）、覚えていない → W[0] で 0日（すぐ）", () => {
    expect(nextFsrs(null, true, 0)).toMatchObject({ stability: W[2], days: 4 });
    expect(nextFsrs(null, false, 0)).toMatchObject({ stability: W[0], days: 0 });
    expect(nextFsrs(null, false, 0).difficulty).toBeGreaterThan(nextFsrs(null, true, 0).difficulty);
  });

  test("FS-02 安定度と同じ日数たつと、思い出せる確率は 90%", () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 5);
    expect(retrievability(0, 10)).toBe(1);
  });

  test("FS-03 忘れかけたころに覚えていると、安定度が大きく伸びる。すぐ答え直しても、ほとんど伸びない", () => {
    const s = { stability: 10, difficulty: 5 };
    const onTime = nextFsrs(s, true, 10);
    const early = nextFsrs(s, true, 0);
    expect(onTime.stability).toBeGreaterThan(25);
    expect(early.stability).toBeCloseTo(10, 5);
  });

  test("FS-04 覚えていないと、安定度は下がり、難しさは上がる。間隔は最長 365日", () => {
    const s = { stability: 30, difficulty: 5 };
    const forgot = nextFsrs(s, false, 30);
    expect(forgot.stability).toBeLessThan(30);
    expect(forgot.difficulty).toBeGreaterThan(5);
    expect(nextFsrs({ stability: 300, difficulty: 1 }, true, 300).days).toBe(365);
  });
});

describe("FSRS で記録する", () => {
  let me;
  let deck;
  beforeEach(async () => {
    await resetDb();
    me = await createUser();
    await loginAs(me);
    deck = await createDeck(me.id);
  });

  test("FS-05 初めは決まった間隔。FSRS の値は、どちらの決め方でも残す", async () => {
    expect(await getScheduler(me.id)).toBe("fixed");
    const card = await createCard(deck);
    expect((await recordReview(card, true)).days).toBe(1);
    expect((await getCard(card)).fsrs_stability).toBeCloseTo(W[2], 3);
  });

  test("FS-06 「カードごとに合わせる」にすると、FSRS の日数で次に出す。段階（覚え具合の区分）は今までどおり上がる", async () => {
    expect(await saveScheduler(null, formData({ scheduler: "fsrs" }))).toEqual({ error: null, saved: true });
    const card = await createCard(deck);
    const r = await recordReview(card, true);
    expect([r.days, r.box]).toEqual([4, 1]);
    expect((await saveScheduler(null, formData({ scheduler: "other" }))).error).toBeTruthy();
    expect(await getScheduler(me.id)).toBe("fsrs");
  });

  test("FS-07 FSRS の値がない、前から学習していたカードは、今の段階の間隔から始める", async () => {
    await saveScheduler(null, formData({ scheduler: "fsrs" }));
    const card = await createCard(deck, { reviewBox: 3 });
    await pool.query("UPDATE cards SET last_reviewed_at = now() - interval '7 days', review_count = 3 WHERE id = $1", [card]);
    const r = await recordReview(card, true);
    expect(r.days).toBeGreaterThan(7);
  });

  test("FS-08 取り消すと、FSRS の値も答える前に戻る", async () => {
    const card = await createCard(deck);
    await recordReview(card, true);
    const before = await getCard(card);
    const r = await recordReview(card, false);
    await undoReview(r.logId);
    const after = await getCard(card);
    expect([after.fsrs_stability, after.fsrs_difficulty]).toEqual([before.fsrs_stability, before.fsrs_difficulty]);
  });

  test("FS-09 決め方の設定は、その人のカードだけに効く", async () => {
    const other = await createUser({ username: "other" });
    await pool.query("INSERT INTO settings (user_id, level_key, vocab_size, scheduler) VALUES ($1, 'eiken-2', 5000, 'fsrs')", [
      other.id,
    ]);
    const card = await createCard(deck);
    expect((await recordReview(card, true)).days).toBe(1);
  });
});
