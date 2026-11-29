// 管理者の画面の「利用者の一覧」と「利用者ごとの詳しい画面」のための読み出し。
// 管理者だけが使う（app/admin/）。ページを開いた記録（アクセスの記録）は取っていないので、
// 「使った」は、記憶テストに答えた・勉強時間・カードや単語帳を作った・ログインした、の記録から出す。
// カードの文などの中身は出さず、単語帳の名前と数だけを出す
import { pool } from "./db";

const TZ = "Asia/Tokyo";
const TODAY = `(now() AT TIME ZONE '${TZ}')::date`;
const dayOf = (col) => `(${col} AT TIME ZONE '${TZ}')::date`;

// だれが・いつ使ったか（lib/adminStats.js と同じ考え方）
const ACTIVITY = `
  SELECT d.user_id, l.reviewed_at AS at FROM review_logs l JOIN decks d ON d.id = l.deck_id
  UNION ALL SELECT t.user_id, t.recorded_at FROM study_time t
  UNION ALL SELECT d.user_id, c.created_at FROM cards c JOIN decks d ON d.id = c.deck_id
  UNION ALL SELECT d.user_id, d.created_at FROM decks d`;

// 利用者の一覧（おためしユーザーも入れる）。lastActiveAt は、最後に使った・ログインした日時。その新しい順（使っていない人は最後、登録の新しい順）
export async function listAdminUsers() {
  const { rows } = await pool.query(`
    WITH act AS (SELECT user_id, at FROM (${ACTIVITY}) a WHERE user_id IS NOT NULL)
    SELECT u.id, u.username, u.display_name AS "displayName", u.created_at AS "createdAt",
      (u.guest_expires_at IS NOT NULL) AS "isGuest",
      GREATEST((SELECT MAX(at) FROM act WHERE act.user_id = u.id),
               (SELECT MAX(created_at) FROM user_sessions s WHERE s.user_id = u.id)) AS "lastActiveAt",
      (SELECT COUNT(DISTINCT ${dayOf("at")})::int FROM act WHERE act.user_id = u.id AND ${dayOf("at")} > ${TODAY} - 30) AS "activeDays30",
      (SELECT COUNT(*)::int FROM decks d WHERE d.user_id = u.id) AS decks,
      (SELECT COUNT(*)::int FROM cards c JOIN decks d ON d.id = c.deck_id WHERE d.user_id = u.id) AS cards,
      (SELECT COUNT(*)::int FROM review_logs l JOIN decks d ON d.id = l.deck_id
        WHERE d.user_id = u.id AND ${dayOf("l.reviewed_at")} > ${TODAY} - 30) AS "reviews30",
      (SELECT COALESCE(SUM(seconds), 0)::int FROM study_time t
        WHERE t.user_id = u.id AND ${dayOf("t.recorded_at")} > ${TODAY} - 30) AS "studySeconds30"
    FROM users u
    ORDER BY "lastActiveAt" DESC NULLS LAST, u.created_at DESC`);
  return rows;
}

// 利用者1人の詳しい情報。いなければ null。
// { user, totals, daily（直近 days 日、古い順）, events（直近 days 日の動き、新しい順） }
export async function getAdminUser(userId, { days = 30 } = {}) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const { rows: users } = await pool.query(
    `SELECT u.id, u.username, u.display_name AS "displayName", u.created_at AS "createdAt",
       u.guest_expires_at AS "guestExpiresAt", u.terms_version AS "termsVersion", u.terms_agreed_at AS "termsAgreedAt",
       (u.recovery_code_hash IS NOT NULL) AS "hasRecoveryCode",
       (SELECT COUNT(*)::int FROM passkeys p WHERE p.user_id = u.id) AS passkeys,
       (SELECT COUNT(*)::int FROM api_keys k WHERE k.user_id = u.id) AS "apiKeys",
       (SELECT COUNT(*)::int FROM user_sessions s WHERE s.user_id = u.id AND s.expires_at > now()) AS sessions,
       (SELECT MAX(created_at) FROM user_sessions s WHERE s.user_id = u.id) AS "lastLoginAt"
     FROM users u WHERE u.id = $1`,
    [id]
  );
  if (users.length === 0) return null;

  const [totals, daily, events] = await Promise.all([
    pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM decks WHERE user_id = $1) AS decks,
         (SELECT COUNT(*)::int FROM decks WHERE user_id = $1 AND published_at IS NOT NULL) AS published,
         (SELECT COUNT(*)::int FROM cards c JOIN decks d ON d.id = c.deck_id WHERE d.user_id = $1) AS cards,
         (SELECT COUNT(*)::int FROM review_logs l JOIN decks d ON d.id = l.deck_id WHERE d.user_id = $1) AS reviews,
         (SELECT COALESCE(SUM(seconds), 0)::int FROM study_time WHERE user_id = $1) AS "studySeconds",
         (SELECT MAX(at) FROM (${ACTIVITY}) a WHERE a.user_id = $1) AS "lastActiveAt"`,
      [id]
    ),
    pool.query(
      `WITH span AS (SELECT generate_series(${TODAY} - ($2::int - 1), ${TODAY}, '1 day')::date AS day)
       SELECT to_char(s.day, 'YYYY-MM-DD') AS day,
         (SELECT COUNT(*)::int FROM review_logs l JOIN decks d ON d.id = l.deck_id
           WHERE d.user_id = $1 AND ${dayOf("l.reviewed_at")} = s.day) AS reviews,
         (SELECT COALESCE(SUM(seconds), 0)::int FROM study_time t
           WHERE t.user_id = $1 AND ${dayOf("t.recorded_at")} = s.day) AS "studySeconds",
         (SELECT COUNT(*)::int FROM cards c JOIN decks d ON d.id = c.deck_id
           WHERE d.user_id = $1 AND ${dayOf("c.created_at")} = s.day) AS "cardsCreated"
       FROM span s ORDER BY s.day`,
      [id, days]
    ),
    // 動きは、日と単語帳ごとにまとめる（1問ずつだと多すぎるため）。at はその日のいちばん最後の時刻
    pool.query(
      `WITH since AS (SELECT ${TODAY} - ($2::int - 1) AS day)
       SELECT e.*, to_char(${dayOf("e.at")}, 'YYYY-MM-DD') AS day FROM (
         SELECT 'review' AS type, MAX(l.reviewed_at) AS at, d.name AS "deckName",
           COUNT(*)::int AS count, COUNT(*) FILTER (WHERE l.remembered)::int AS remembered, NULL::text AS kind, NULL::int AS seconds
         FROM review_logs l JOIN decks d ON d.id = l.deck_id
         WHERE d.user_id = $1 AND ${dayOf("l.reviewed_at")} >= (SELECT day FROM since)
         GROUP BY ${dayOf("l.reviewed_at")}, d.id, d.name
         UNION ALL
         SELECT 'study', MAX(t.recorded_at), d.name, COUNT(*)::int, NULL, t.kind, SUM(t.seconds)::int
         FROM study_time t LEFT JOIN decks d ON d.id = t.deck_id
         WHERE t.user_id = $1 AND ${dayOf("t.recorded_at")} >= (SELECT day FROM since)
         GROUP BY ${dayOf("t.recorded_at")}, t.deck_id, d.name, t.kind
         UNION ALL
         SELECT 'cards', MAX(c.created_at), d.name, COUNT(*)::int, NULL, NULL, NULL
         FROM cards c JOIN decks d ON d.id = c.deck_id
         WHERE d.user_id = $1 AND ${dayOf("c.created_at")} >= (SELECT day FROM since)
         GROUP BY ${dayOf("c.created_at")}, d.id, d.name
         UNION ALL
         SELECT 'deck', d.created_at, d.name, 1, NULL, d.kind, NULL
         FROM decks d WHERE d.user_id = $1 AND ${dayOf("d.created_at")} >= (SELECT day FROM since)
         UNION ALL
         SELECT 'login', s.created_at, NULL, 1, NULL, NULL, NULL
         FROM user_sessions s WHERE s.user_id = $1 AND ${dayOf("s.created_at")} >= (SELECT day FROM since)
       ) e
       ORDER BY at DESC
       LIMIT 300`,
      [id, days]
    ),
  ]);

  return { user: users[0], totals: totals.rows[0], daily: daily.rows, events: events.rows };
}
