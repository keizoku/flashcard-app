import "server-only";
import { pool } from "./db.js";
import { nextFsrs, stateFromBox } from "./fsrs.js";
import { INTERVAL_DAYS, MAX_BOX, nextDueSql } from "./review.js";

// 記憶テストの「覚えている / 覚えていない」を記録する・取り消す。
// 学習の画面（app/decks/[id]/study/actions.js）と、AI のアプリの窓口（lib/mcp.js）の両方が使う。
// どちらも、userId の人のカードだけを扱う（ほかの人のカードは「見つからない」）

// 記録して、次に出す日時を決める → { error: null, box, days, dueAt, logId } / { error }
// 段階（box）は覚え具合の区分（統計）に使うので、どちらの決め方でも今までどおり上げ下げする。
// 次に出すまでの日数は、設定が「決まった間隔」なら段階の日数、「カードごとに合わせる」なら FSRS の日数
export async function recordReviewFor(userId, cardId, remembered) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT c.deck_id, c.review_box, c.review_due_at, c.last_reviewed_at, c.fsrs_stability, c.fsrs_difficulty,
              EXTRACT(EPOCH FROM now() - c.last_reviewed_at) / 86400 AS elapsed_days,
              COALESCE((SELECT s.scheduler FROM settings s WHERE s.user_id = d.user_id), 'fixed') AS scheduler
       FROM cards c JOIN decks d ON d.id = c.deck_id
       WHERE c.id = $1 AND d.user_id = $2
       FOR UPDATE OF c`,
      [cardId, userId]
    );
    const card = rows[0];
    if (!card) {
      await client.query("ROLLBACK");
      return { error: "カードが見つかりません" };
    }

    const box = remembered ? Math.min(card.review_box + 1, MAX_BOX) : 0;
    const prevFsrs = card.fsrs_stability
      ? { stability: card.fsrs_stability, difficulty: card.fsrs_difficulty }
      : card.last_reviewed_at
        ? stateFromBox(INTERVAL_DAYS[card.review_box])
        : null;
    const fsrs = nextFsrs(prevFsrs, Boolean(remembered), Number(card.elapsed_days ?? 0));
    const days = card.scheduler === "fsrs" ? fsrs.days : INTERVAL_DAYS[box];
    const { rows: updated } = await client.query(
      `UPDATE cards SET
         review_box = $2,
         review_due_at = ${nextDueSql("now()", "$3::int")},
         last_reviewed_at = now(),
         review_count = review_count + 1,
         lapse_count = lapse_count + CASE WHEN $4 THEN 0 ELSE 1 END,
         fsrs_stability = $5,
         fsrs_difficulty = $6
       WHERE id = $1
       RETURNING review_due_at`,
      [cardId, box, days, Boolean(remembered), fsrs.stability, fsrs.difficulty]
    );
    const log = await client.query(
      `INSERT INTO review_logs (card_id, deck_id, remembered, prev_box, prev_due_at, prev_last_reviewed_at,
                                prev_stability, prev_difficulty)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [cardId, card.deck_id, Boolean(remembered), card.review_box, card.review_due_at, card.last_reviewed_at,
        card.fsrs_stability, card.fsrs_difficulty]
    );
    await client.query("COMMIT");
    return { error: null, box, days, dueAt: updated[0].review_due_at, logId: Number(log.rows[0].id) };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// 直前の答えを取り消して、答える前の状態に戻す（そのカードの最新の記録だけ取り消せる）→ { error: null } / { error }
export async function undoReviewFor(userId, logId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT l.card_id, l.remembered, l.prev_box, l.prev_due_at, l.prev_last_reviewed_at, l.prev_stability, l.prev_difficulty
       FROM review_logs l JOIN decks d ON d.id = l.deck_id
       WHERE l.id = $1 AND d.user_id = $2
         AND l.id = (SELECT max(id) FROM review_logs WHERE card_id = l.card_id)
       FOR UPDATE OF l`,
      [logId, userId]
    );
    const log = rows[0];
    if (!log || log.card_id === null || log.prev_box === null) {
      await client.query("ROLLBACK");
      return { error: "この答えは取り消せません" };
    }
    await client.query(
      `UPDATE cards SET
         review_box = $2,
         review_due_at = $3,
         last_reviewed_at = $4,
         review_count = GREATEST(review_count - 1, 0),
         lapse_count = GREATEST(lapse_count - CASE WHEN $5 THEN 0 ELSE 1 END, 0),
         fsrs_stability = $6,
         fsrs_difficulty = $7
       WHERE id = $1`,
      [log.card_id, log.prev_box, log.prev_due_at, log.prev_last_reviewed_at, log.remembered, log.prev_stability,
        log.prev_difficulty]
    );
    await client.query("DELETE FROM review_logs WHERE id = $1", [logId]);
    await client.query("COMMIT");
    return { error: null };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
