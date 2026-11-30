// 機能の要望（app/requests/ で出し、管理者の画面で読む）。
// やり取りはしないので、読みやすいように、分類・種類・大事さを選んでもらい、文は短く2つだけ書いてもらう
import "server-only";
import { pool } from "./db";
import { REQUEST_CATEGORIES, REQUEST_KINDS } from "./featureRequestOptions";
import { clientIp, hashIp } from "./guest";

// 選ぶものの一覧・ラベル・フォームの確かめ方は、画面（ブラウザ）でも使うので featureRequestOptions.js に置く
export * from "./featureRequestOptions";

export const MAX_REQUESTS_PER_IP = 5; // 同じ接続元から、1日に出せる数
export const MAX_REQUESTS_PER_DAY = 200; // 全体で、1日に受け付ける数
const REQUEST_HOURS = 24;
const countRequests = () => process.env.NODE_ENV !== "development";

// 要望を保存する → { id } か { error }。user: ログイン中の人（いなければ null）。headers: 接続元を数えるため
export async function saveFeatureRequest(value, { user = null, headers }) {
  const ipHash = hashIp(clientIp(headers));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('flashcard-feature-request'))");
    if (countRequests()) {
      const { rows } = await client.query(
        `SELECT
           (SELECT COUNT(*)::int FROM feature_requests WHERE ip_hash = $1 AND created_at > now() - make_interval(hours => $2)) AS from_ip,
           (SELECT COUNT(*)::int FROM feature_requests WHERE created_at > now() - make_interval(hours => $2)) AS today`,
        [ipHash, REQUEST_HOURS]
      );
      if (rows[0].from_ip >= MAX_REQUESTS_PER_IP || rows[0].today >= MAX_REQUESTS_PER_DAY) {
        await client.query("ROLLBACK");
        return { error: `要望を出せるのは、同じ場所から1日に${MAX_REQUESTS_PER_IP}件までです。時間をおいてお試しください` };
      }
    }
    const { rows } = await client.query(
      `INSERT INTO feature_requests (user_id, category, kind, importance, situation, wish, devices, ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [user?.id ?? null, value.category, value.kind, value.importance, value.situation, value.wish, value.devices, ipHash]
    );
    await client.query("COMMIT");
    return { id: Number(rows[0].id) };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// 1日たった要望の、接続元のハッシュを消す（回数を数え終わったら、いらないため）。Cron から呼ぶ
export async function forgetRequestIps() {
  const { rowCount } = await pool.query(
    "UPDATE feature_requests SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < now() - make_interval(hours => $1)",
    [REQUEST_HOURS]
  );
  return rowCount;
}

// 管理者の画面: 分類ごとの数（種類ごとの数・大事さの合計・30日の数も）。大事さの合計が多い順
export async function getRequestSummary() {
  const { rows } = await pool.query(
    `SELECT category, kind, COUNT(*)::int AS count, SUM(importance)::int AS weight,
            COUNT(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS recent
     FROM feature_requests GROUP BY category, kind`
  );
  const total = rows.reduce((a, r) => a + r.count, 0);
  const byCategory = REQUEST_CATEGORIES.map((c) => {
    const rs = rows.filter((r) => r.category === c.value);
    const kinds = Object.fromEntries(REQUEST_KINDS.map((k) => [k.value, rs.find((r) => r.kind === k.value)?.count ?? 0]));
    return {
      category: c.value,
      label: c.label,
      count: rs.reduce((a, r) => a + r.count, 0),
      weight: rs.reduce((a, r) => a + r.weight, 0),
      recent: rs.reduce((a, r) => a + r.recent, 0),
      kinds,
    };
  }).filter((c) => c.count > 0);
  byCategory.sort((a, b) => b.weight - a.weight || b.count - a.count);
  return { total, byCategory };
}

// 管理者の画面: 要望の一覧（新しい順）。だれが出したかは ID だけ（ログインしていなければ null）
export async function listFeatureRequests({ category = null, kind = null, limit = 200 } = {}) {
  const { rows } = await pool.query(
    `SELECT r.id, r.category, r.kind, r.importance, r.situation, r.wish, r.devices, r.created_at AS "createdAt",
            r.user_id AS "userId", u.username
     FROM feature_requests r LEFT JOIN users u ON u.id = r.user_id
     WHERE ($1::text IS NULL OR r.category = $1) AND ($2::text IS NULL OR r.kind = $2)
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT $3`,
    [category, kind, limit]
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}
