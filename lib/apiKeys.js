import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { pool } from "./db.js";
import { needsTermsAgreement } from "./terms.js";

// API の鍵（AI のアプリから /api/mcp を呼ぶときに使う）。
// 鍵は「fck_」＋ランダムな値。DB には sha256 だけを保存し、鍵そのものは作ったときに一度だけ返す

export const API_KEY_PREFIX = "fck_";
export const MAX_API_KEYS = 5; // 1人が持てる鍵の数
export const MAX_API_KEY_NAME_LENGTH = 30;
export const RATE_LIMIT_PER_MINUTE = 60; // 1つの鍵で、1分に呼べる回数

const hashKey = (key) => createHash("sha256").update(String(key)).digest("hex");

// 鍵を作る。user: getCurrentUser() の値 → { key, id } / { error }
export async function createApiKey(user, rawName) {
  if (!user || user.guestExpiresAt) return { error: "おためし中は使えません" };
  const name = String(rawName ?? "").trim().slice(0, MAX_API_KEY_NAME_LENGTH) || "AI のアプリ";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // 同じ人が同時に作っても、数をこえないように
    await client.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [user.id]);
    const { rows: count } = await client.query("SELECT COUNT(*)::int AS n FROM api_keys WHERE user_id = $1", [user.id]);
    if (count[0].n >= MAX_API_KEYS) {
      await client.query("ROLLBACK");
      return { error: `鍵は ${MAX_API_KEYS} 個までです。使っていない鍵を消してから作ってください` };
    }
    const key = API_KEY_PREFIX + randomBytes(32).toString("base64url");
    const { rows } = await client.query(
      "INSERT INTO api_keys (user_id, name, key_hash, key_prefix) VALUES ($1, $2, $3, $4) RETURNING id",
      [user.id, name, hashKey(key), key.slice(0, API_KEY_PREFIX.length + 4)]
    );
    await client.query("COMMIT");
    return { key, id: rows[0].id };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// 自分の鍵の一覧（鍵そのものは返さない。見分けるための先頭の数文字だけ）
export async function listApiKeys(userId) {
  const { rows } = await pool.query(
    `SELECT id, name, key_prefix AS "keyPrefix", created_at AS "createdAt", last_used_at AS "lastUsedAt"
     FROM api_keys WHERE user_id = $1 ORDER BY id`,
    [userId]
  );
  return rows;
}

// 鍵を消す（自分のものだけ）
export async function deleteApiKey(userId, keyId) {
  const { rowCount } = await pool.query("DELETE FROM api_keys WHERE id = $1 AND user_id = $2", [keyId, userId]);
  return { deleted: rowCount > 0 };
}

// Authorization: Bearer <鍵> から、だれの鍵かを調べる → { user, keyId } / null。
// 期限の過ぎたおためしユーザー・今の利用規約に同意していない人の鍵は使えない
export async function authenticateApiKey(authorization) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(authorization ?? "").trim());
  if (!m || !m[1].startsWith(API_KEY_PREFIX) || m[1].length > 200) return null;
  const { rows } = await pool.query(
    `SELECT k.id AS "keyId", u.id, u.username, u.guest_expires_at AS "guestExpiresAt", u.terms_version AS "termsVersion"
     FROM api_keys k JOIN users u ON u.id = k.user_id
     WHERE k.key_hash = $1 AND (u.guest_expires_at IS NULL OR u.guest_expires_at > now())`,
    [hashKey(m[1])]
  );
  const row = rows[0];
  if (!row || needsTermsAgreement(row)) return null;
  await pool.query("UPDATE api_keys SET last_used_at = now() WHERE id = $1", [row.keyId]);
  const { keyId, ...user } = row;
  return { user, keyId };
}

// 呼び出しを1回数え、1分の上限をこえていなければ true
export async function takeRateLimit(keyId) {
  await pool.query("DELETE FROM api_rate WHERE window_start < now() - interval '1 hour'");
  const { rows } = await pool.query(
    `INSERT INTO api_rate (key_id, window_start, count) VALUES ($1, date_trunc('minute', now()), 1)
     ON CONFLICT (key_id, window_start) DO UPDATE SET count = api_rate.count + 1
     RETURNING count`,
    [keyId]
  );
  return rows[0].count <= RATE_LIMIT_PER_MINUTE;
}
