import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { RATE_LIMIT_PER_MINUTE } from "./apiKeys.js";
import { appOrigin } from "./appUrl.js";
import { pool } from "./db.js";
import { getOauthClient, redirectUriAllowed } from "./oauthClients.js";
import { needsTermsAgreement } from "./terms.js";
import { APP_NAME } from "./appName.js";

// AI のアプリ（Claude）と、API の鍵なしでつなぐしくみ（OAuth 2.1）。このアプリが、許可を出す側と、使われる側の両方になる。
//   1. /oauth/authorize で利用者が許可する → 一度だけ使えるコードを渡す
//   2. /oauth/token でコードをトークンに替える（PKCE で、許可を頼んだアプリ本人かを確かめる）
//   3. アプリは /api/mcp を、トークンを付けて呼ぶ
// コードとトークンは sha256 だけを保存する

export const ACCESS_PREFIX = "fca_";
export const SCOPE = "flashcard"; // 許可は一種類（API の鍵でできることと同じ）
export const MAX_CONNECTIONS = 10; // 1人の接続の数。こえたら、いちばん長く使っていないものを消す
export const CODE_MINUTES = 5;
export const ACCESS_SECONDS = 60 * 60;
export const REFRESH_DAYS = 30; // 使うたびに30日のびる
// 使ったあとの更新用のトークンを、もう一度使ってもよい秒数（答えが届かず、送り直したとき・同時に送ったとき）。
// これを過ぎて使われたら、盗まれたと考えて、接続ごと消す
export const REUSE_GRACE_SECONDS = 30;

export const mcpResource = () => `${appOrigin()}/api/mcp`;
export const resourceMetadataUrl = () => `${appOrigin()}/.well-known/oauth-protected-resource/api/mcp`;

export const protectedResourceMetadata = () => ({
  resource: mcpResource(),
  authorization_servers: [appOrigin()],
  bearer_methods_supported: ["header"],
  scopes_supported: [SCOPE],
  resource_name: APP_NAME,
});

export const authorizationServerMetadata = () => ({
  issuer: appOrigin(),
  authorization_endpoint: `${appOrigin()}/oauth/authorize`,
  token_endpoint: `${appOrigin()}/oauth/token`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  scopes_supported: [SCOPE],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});

const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
const randomToken = (prefix) => prefix + randomBytes(32).toString("base64url");
const canConnect = (u) => Boolean(u) && !u.guestExpiresAt && !needsTermsAgreement(u);

async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// ---- 1. 許可 ----------------------------------------------------------------

export const AUTHORIZE_PARAMS = [
  "response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "resource", "state", "scope",
];

// アプリへ戻る URL（戻る先は、確かめたものだけを渡すこと）
export function callbackUrl(request, values) {
  const url = new URL(request.redirectUri);
  for (const [k, v] of Object.entries(values)) url.searchParams.set(k, v);
  if (request.state) url.searchParams.set("state", request.state);
  url.searchParams.set("iss", appOrigin());
  return url.toString();
}

// 許可の頼みを確かめる。params: { 名前: 値 }（同じ名前が2つあると配列）
//   { error }      … アプリか戻る先が正しくない（アプリには戻らず、画面に出す）
//   { redirectTo } … ほかのまちがい（アプリに戻って知らせる）
//   { request }    … 正しい
export async function checkAuthorizeRequest(params) {
  const { client_id: clientId, redirect_uri: redirectUri } = params;
  const client = await getOauthClient(clientId);
  if (!client) return { error: "このアプリとはつなげません（今つなげるのは Claude だけです）。時間をおいて、もう一度試してください" };
  if (!redirectUriAllowed(redirectUri, client.redirectUris)) return { error: "アプリへ戻る先が正しくないため、つなげません" };

  const state = typeof params.state === "string" ? params.state : "";
  const request = { client, redirectUri, state, codeChallenge: params.code_challenge, resource: params.resource };
  const fail = (error, description) => ({
    redirectTo: callbackUrl({ ...request, state: state.slice(0, 2000) }, { error, error_description: description }),
  });
  if (AUTHORIZE_PARAMS.some((k) => Array.isArray(params[k])) || state.length > 2000) {
    return fail("invalid_request", "duplicate or too long parameter");
  }
  if (params.response_type !== "code") return fail("unsupported_response_type", "response_type must be code");
  if (params.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(params.code_challenge ?? "")) {
    return fail("invalid_request", "PKCE with S256 is required");
  }
  if (params.resource !== mcpResource()) return fail("invalid_target", `resource must be ${mcpResource()}`);
  return { request };
}

// 利用者が許可したとき。一度だけ使えるコードを作る（request は checkAuthorizeRequest で確かめたもの）
export async function createAuthorizationCode(user, request) {
  if (!canConnect(user)) throw new Error("この利用者は接続を許可できません");
  const code = randomToken("fcc_");
  await pool.query(
    `INSERT INTO oauth_codes (code_hash, user_id, client_id, redirect_uri, code_challenge, resource, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7))`,
    [hash(code), user.id, request.client.clientId, request.redirectUri, request.codeChallenge, request.resource, CODE_MINUTES]
  );
  return code;
}

// ---- 2. トークン --------------------------------------------------------------

const oauthError = (error, description) => ({ status: 400, body: { error, error_description: description } });
const badGrant = () => oauthError("invalid_grant", "the grant is invalid, expired or revoked");

async function loadUser(db, userId) {
  const { rows } = await db.query(
    `SELECT id, guest_expires_at AS "guestExpiresAt", terms_version AS "termsVersion" FROM users WHERE id = $1`,
    [userId]
  );
  return rows[0];
}

async function issueTokens(db, connectionId) {
  const access = randomToken(ACCESS_PREFIX);
  const refresh = randomToken("fcr_");
  await db.query("DELETE FROM oauth_tokens WHERE connection_id = $1 AND expires_at < now()", [connectionId]);
  await db.query(
    `INSERT INTO oauth_tokens (token_hash, connection_id, kind, expires_at)
     VALUES ($1, $3, 'access', now() + make_interval(secs => $4)), ($2, $3, 'refresh', now() + make_interval(days => $5))`,
    [hash(access), hash(refresh), connectionId, ACCESS_SECONDS, REFRESH_DAYS]
  );
  return {
    status: 200,
    body: { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE },
  };
}

// コード → トークン
async function exchangeCode(p) {
  if (!p.code || !p.redirect_uri || !/^[A-Za-z0-9._~-]{43,128}$/.test(p.code_verifier ?? "")) {
    return oauthError("invalid_request", "code, redirect_uri and code_verifier are required");
  }
  return transaction(async (db) => {
    const { rows } = await db.query(
      "SELECT *, expires_at > now() AS alive FROM oauth_codes WHERE code_hash = $1 FOR UPDATE",
      [hash(p.code)]
    );
    const c = rows[0];
    const challenge = createHash("sha256").update(p.code_verifier).digest("base64url");
    if (!c || c.client_id !== p.client_id || c.redirect_uri !== p.redirect_uri || c.code_challenge !== challenge) return badGrant();
    if (c.used_at) {
      // 一度使ったコードがまた使われた。もれたと考えて、そのコードでできた接続を消す
      if (c.connection_id) await db.query("DELETE FROM oauth_connections WHERE id = $1", [c.connection_id]);
      return badGrant();
    }
    if (!c.alive || c.resource !== mcpResource()) return badGrant();
    // 同じ人が同時につないでも、数をこえないように
    await db.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [c.user_id]);
    if (!canConnect(await loadUser(db, c.user_id))) return badGrant();
    await db.query(
      `DELETE FROM oauth_connections WHERE id IN (
         SELECT id FROM oauth_connections WHERE user_id = $1
         ORDER BY COALESCE(last_used_at, created_at) DESC, id DESC OFFSET $2)`,
      [c.user_id, MAX_CONNECTIONS - 1]
    );
    const { rows: made } = await db.query(
      "INSERT INTO oauth_connections (user_id, client_id, resource) VALUES ($1, $2, $3) RETURNING id",
      [c.user_id, c.client_id, c.resource]
    );
    await db.query("UPDATE oauth_codes SET used_at = now(), connection_id = $2 WHERE code_hash = $1", [c.code_hash, made[0].id]);
    return issueTokens(db, made[0].id);
  });
}

// 更新用のトークン → 新しいトークン（更新用のトークンも替える）
async function refreshTokens(p) {
  if (!p.refresh_token) return oauthError("invalid_request", "refresh_token is required");
  const tokenHash = hash(p.refresh_token);
  return transaction(async (db) => {
    const { rows: found } = await db.query(
      "SELECT connection_id FROM oauth_tokens WHERE token_hash = $1 AND kind = 'refresh'",
      [tokenHash]
    );
    if (!found[0]) return badGrant();
    // 先に接続の行を押さえてから、トークンを読む（同時に送られても、1つずつ確かめる）
    const { rows: connections } = await db.query("SELECT * FROM oauth_connections WHERE id = $1 FOR UPDATE", [
      found[0].connection_id,
    ]);
    const connection = connections[0];
    if (!connection || connection.client_id !== p.client_id) return badGrant();
    const { rows } = await db.query(
      `SELECT expires_at > now() AS alive, used_at IS NOT NULL AS used,
              used_at < now() - make_interval(secs => $2) AS reused
       FROM oauth_tokens WHERE token_hash = $1`,
      [tokenHash, REUSE_GRACE_SECONDS]
    );
    const token = rows[0];
    if (!token?.alive) return badGrant();
    if (token.reused) {
      await db.query("DELETE FROM oauth_connections WHERE id = $1", [connection.id]);
      return badGrant();
    }
    if (connection.resource !== mcpResource() || !canConnect(await loadUser(db, connection.user_id))) return badGrant();
    if (!token.used) await db.query("UPDATE oauth_tokens SET used_at = now() WHERE token_hash = $1", [tokenHash]);
    return issueTokens(db, connection.id);
  });
}

// /oauth/token の中身。p: { 名前: 値 } → { status, body }
export async function handleTokenRequest(p) {
  if (!p.client_id) return oauthError("invalid_request", "client_id is required");
  // アプリの秘密は使わない（PKCE で確かめる）。送ってきたら断る
  if (p.client_secret || p.client_assertion) return oauthError("invalid_client", "client authentication is not supported");
  if (p.resource && p.resource !== mcpResource()) return oauthError("invalid_target", `resource must be ${mcpResource()}`);
  if (p.grant_type === "authorization_code") return exchangeCode(p);
  if (p.grant_type === "refresh_token") return refreshTokens(p);
  return oauthError("unsupported_grant_type", "use authorization_code or refresh_token");
}

// ---- 3. 窓口で使う --------------------------------------------------------------

// Authorization: Bearer <トークン> から、だれの接続かを調べる → { user, connectionId } / null
export async function authenticateAccessToken(authorization) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(authorization ?? "").trim());
  if (!m || !m[1].startsWith(ACCESS_PREFIX) || m[1].length > 200) return null;
  const { rows } = await pool.query(
    `SELECT c.id AS "connectionId", u.id, u.username, u.guest_expires_at AS "guestExpiresAt", u.terms_version AS "termsVersion"
     FROM oauth_tokens t JOIN oauth_connections c ON c.id = t.connection_id JOIN users u ON u.id = c.user_id
     WHERE t.token_hash = $1 AND t.kind = 'access' AND t.expires_at > now() AND c.resource = $2`,
    [hash(m[1]), mcpResource()]
  );
  if (!rows[0] || !canConnect(rows[0])) return null;
  const { connectionId, ...user } = rows[0];
  return { user, connectionId };
}

// 呼び出しを1回数え、使った日時を残す。1分の上限をこえていなければ true
export async function takeConnectionRate(connectionId) {
  const { rows } = await pool.query(
    `UPDATE oauth_connections SET last_used_at = now(),
       rate_count = CASE WHEN rate_window = date_trunc('minute', now()) THEN rate_count + 1 ELSE 1 END,
       rate_window = date_trunc('minute', now())
     WHERE id = $1 RETURNING rate_count`,
    [connectionId]
  );
  return rows.length > 0 && rows[0].rate_count <= RATE_LIMIT_PER_MINUTE;
}

// ---- 接続の一覧・解除・片付け ------------------------------------------------------

const LIVE = `EXISTS (SELECT 1 FROM oauth_tokens t
  WHERE t.connection_id = c.id AND t.kind = 'refresh' AND t.used_at IS NULL AND t.expires_at > now())`;

// 自分の接続の一覧（期限の切れたものは出さない）
export async function listConnections(userId) {
  const { rows } = await pool.query(
    `SELECT c.id, o.name, c.created_at AS "createdAt", c.last_used_at AS "lastUsedAt"
     FROM oauth_connections c JOIN oauth_clients o ON o.client_id = c.client_id
     WHERE c.user_id = $1 AND ${LIVE} ORDER BY c.id`,
    [userId]
  );
  return rows;
}

// 接続を解除する（自分のものだけ）。その接続のトークンは、すぐに使えなくなる
export async function deleteConnection(userId, id) {
  const { rowCount } = await pool.query("DELETE FROM oauth_connections WHERE id = $1 AND user_id = $2", [id, userId]);
  return { deleted: rowCount > 0 };
}

// AI のアプリとつないでいるか（API の鍵か、OAuth の接続がある）
export async function hasAiConnection(userId) {
  const { rows } = await pool.query(
    `SELECT EXISTS (SELECT 1 FROM api_keys WHERE user_id = $1)
         OR EXISTS (SELECT 1 FROM oauth_connections c WHERE c.user_id = $1 AND ${LIVE}) AS has`,
    [userId]
  );
  return rows[0].has;
}

// 期限の切れたコード・トークン・接続を消す（1日1回の片付け）。
// 使ったコードは、また使われたときに気づけるよう、期限から1日は残す
export async function cleanupOauth() {
  await pool.query("DELETE FROM oauth_codes WHERE expires_at < now() - interval '1 day'");
  await pool.query("DELETE FROM oauth_tokens WHERE expires_at < now()");
  const { rowCount } = await pool.query(`DELETE FROM oauth_connections c WHERE NOT ${LIVE}`);
  return rowCount;
}
