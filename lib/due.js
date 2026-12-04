import "server-only";
import { pool } from "./db.js";
import { DAY_START_HOUR, TIME_ZONE } from "./review.js";

// 今日学習するカードを決める。
// 期限が来た復習のカードは全部出す。まだ学習していない（新しい）カードは、
// 単語帳ごとに 1日 new_per_day 枚まで（字幕からまとめて入れても、数日後に復習が山にならないように）

export const DEFAULT_NEW_PER_DAY = 20;
// 設定で選べる値。null は上限なし
export const NEW_PER_DAY_CHOICES = [5, 10, 20, 30, 50, null];

// 今日（朝4時に日付が変わる）の始まりの日時を返す SQL の式
export const TODAY_START_SQL = `((date_trunc('day', now() AT TIME ZONE '${TIME_ZONE}' - make_interval(hours => ${DAY_START_HOUR}))
  + make_interval(hours => ${DAY_START_HOUR})) AT TIME ZONE '${TIME_ZONE}')`;

// その人の上限（null は上限なし）
export async function getNewPerDay(userId) {
  const { rows } = await pool.query("SELECT new_per_day FROM settings WHERE user_id = $1", [userId]);
  return rows.length ? rows[0].new_per_day : DEFAULT_NEW_PER_DAY;
}

// 単語帳（deckExpr）で、今日あと何枚、新しいカードを出せるかの SQL の式。limitExpr が NULL なら上限なし（大きな数）。
// 今日初めて答えたカード（答える前に一度も学習していない記録）を数える。取り消すと記録が消えるので、数も戻る
export function newLeftSql(deckExpr, limitExpr) {
  return `GREATEST(COALESCE(${limitExpr}, 1000000) - (
    SELECT COUNT(*) FROM review_logs nl
    WHERE nl.deck_id = ${deckExpr} AND nl.prev_last_reviewed_at IS NULL AND nl.prev_box = 0
      AND nl.reviewed_at >= ${TODAY_START_SQL}), 0)`;
}

// 単語帳（alias.id）の、今日の枚数の SQL の式。cards は c で LEFT JOIN し、GROUP BY 単語帳 にしておく
export function dueCountSql(deckAlias, cardAlias, limitExpr) {
  return `(COUNT(${cardAlias}.id) FILTER (WHERE ${cardAlias}.review_due_at <= now())
    + LEAST(COUNT(${cardAlias}.id) FILTER (WHERE ${cardAlias}.review_due_at IS NULL), ${newLeftSql(`${deckAlias}.id`, limitExpr)}))::int`;
}

// 今日学習するカードの id（出す順）。期限を過ぎたもの（古い順）→ 新しいカード（登録順、上限まで）
export async function dueCardIds(userId, deckId, { limit = null } = {}) {
  const newPerDay = await getNewPerDay(userId);
  const { rows } = await pool.query(
    `SELECT id FROM (
       SELECT c.id, c.review_due_at,
              row_number() OVER (PARTITION BY c.review_due_at IS NULL ORDER BY c.review_due_at, c.id) AS n
       FROM cards c JOIN decks d ON d.id = c.deck_id
       WHERE d.id = $1 AND d.user_id = $2 AND (c.review_due_at IS NULL OR c.review_due_at <= now())
     ) x
     WHERE review_due_at IS NOT NULL OR n <= ${newLeftSql("$1", "$3::int")}
     ORDER BY review_due_at ASC NULLS LAST, id
     ${limit ? "LIMIT $4" : ""}`,
    limit ? [deckId, userId, newPerDay, limit] : [deckId, userId, newPerDay]
  );
  return rows.map((r) => r.id);
}

// 単語帳ごとの今日の枚数 → Map(deckId → 枚数)
export async function dueCountsByDeck(userId) {
  const newPerDay = await getNewPerDay(userId);
  const { rows } = await pool.query(
    `SELECT d.id, ${dueCountSql("d", "c", "$2::int")} AS due
     FROM decks d LEFT JOIN cards c ON c.deck_id = d.id
     WHERE d.user_id = $1 GROUP BY d.id`,
    [userId, newPerDay]
  );
  return new Map(rows.map((r) => [r.id, r.due]));
}

// 新しいカードの、今日の残りと上限 → { left, limit, waiting }（waiting: 上限のため明日以降に回る新しいカードの数）
export async function newCardStatus(userId, deckId) {
  const newPerDay = await getNewPerDay(userId);
  const { rows } = await pool.query(
    `SELECT ${newLeftSql("$1", "$2::int")}::int AS left,
            (SELECT COUNT(*)::int FROM cards WHERE deck_id = $1 AND review_due_at IS NULL) AS new_count`,
    [deckId, newPerDay]
  );
  const { left, new_count } = rows[0];
  return { limit: newPerDay, left: newPerDay === null ? null : left, waiting: Math.max(new_count - left, 0) };
}
