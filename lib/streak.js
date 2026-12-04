import "server-only";
import { pool } from "./db.js";
import { DAY_START_HOUR, TIME_ZONE } from "./review.js";
import { TODAY_START_SQL } from "./due.js";

// 続けた日数と、今日答えた数。学習の日は朝4時（日本時間）に変わる。
// 今日まだ学習していなくても、昨日まで続いていれば、その日数を出す（今日学習すれば続く）
const DAY_SQL = `((l.reviewed_at AT TIME ZONE '${TIME_ZONE}') - make_interval(hours => ${DAY_START_HOUR}))::date`;

export async function getStreak(userId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT ${DAY_SQL} AS day
     FROM review_logs l JOIN decks d ON d.id = l.deck_id
     WHERE d.user_id = $1 AND l.reviewed_at > now() - interval '400 days'
     ORDER BY day DESC`,
    [userId]
  );
  const { rows: today } = await pool.query(
    `SELECT ((now() AT TIME ZONE '${TIME_ZONE}') - make_interval(hours => ${DAY_START_HOUR}))::date AS day,
            (SELECT COUNT(*)::int FROM review_logs l JOIN decks d ON d.id = l.deck_id
             WHERE d.user_id = $1 AND l.reviewed_at >= ${TODAY_START_SQL}) AS answered`,
    [userId]
  );
  return { ...countStreak(rows.map((r) => r.day), today[0].day), answeredToday: today[0].answered };
}

// days: 学習した日（Date、新しい順）、today: 今日の日付 → { days: 続けた日数, studiedToday }
export function countStreak(days, today) {
  const key = (d) => new Date(d).toISOString().slice(0, 10);
  const set = new Set(days.map(key));
  const cursor = new Date(`${key(today)}T00:00:00Z`);
  const studiedToday = set.has(key(cursor));
  if (!studiedToday) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let n = 0;
  while (set.has(key(cursor))) {
    n++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return { days: n, studiedToday };
}
