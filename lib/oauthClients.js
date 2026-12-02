import "server-only";
import { pool } from "./db.js";

// つなぎに来るアプリ（OAuth のクライアント）の情報。登録の窓口は作らず、client_id の URL にある
// 情報（Client ID Metadata Document）を読む。
// 読みに行くのは claude.ai だけ、戻る先も下の2種類だけにして、知らないアプリからの接続と、
// サーバーに好きな URL を読ませるいたずらを防ぐ

const CLIENT_HOST = "claude.ai";
const WEB_CALLBACK = "https://claude.ai/api/mcp/auth_callback"; // Claude（Web 版・スマートフォンなど）
// Claude Code（このパソコンの中に戻る）。ポートは毎回変わるので、見ない
const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1)(?::(\d{1,5}))?(\/[^?#\s\\]*)$/;

const MAX_BYTES = 5 * 1024;
const TIMEOUT_MS = 5000;
const FRESH_MS = 24 * 60 * 60 * 1000; // 1日は、読み直さない
const STALE_MS = 7 * 24 * 60 * 60 * 1000; // 読めないときは、7日前までの控えを使う

class UnavailableError extends Error {} // つながらない・時間切れ・相手のエラー（5xx・429）

export function isAllowedClientId(id) {
  if (typeof id !== "string" || id.length > 300 || !/^https:\/\/claude\.ai\/[A-Za-z0-9/_.-]+$/.test(id)) return false;
  const url = new URL(id);
  return url.host === CLIENT_HOST && url.href === id; // 「..」などで読み替えられる URL は通さない
}

export function isLoopbackRedirect(uri) {
  const m = LOOPBACK.exec(String(uri));
  return Boolean(m) && (m[2] === undefined || (Number(m[2]) >= 1 && Number(m[2]) <= 65535));
}

// 戻る先が、決めた2種類のどちらかで、アプリの情報にも書いてあるか（文字がそのまま同じ。このパソコンの中だけポートは見ない）
export function redirectUriAllowed(uri, registered) {
  if (typeof uri !== "string" || uri.length > 300) return false;
  if (uri === WEB_CALLBACK) return registered.includes(uri);
  if (!isLoopbackRedirect(uri)) return false;
  const withoutPort = (u) => {
    const m = LOOPBACK.exec(u);
    return m && `${m[1]}${m[3]}`;
  };
  return registered.some((r) => withoutPort(r) === withoutPort(uri));
}

async function readLimited(res) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// 読んだ情報を確かめる → { name, redirectUris } / null
export function parseClientDocument(clientId, doc) {
  if (!doc || typeof doc !== "object" || doc.client_id !== clientId) return null;
  if ("client_secret" in doc || "client_secret_expires_at" in doc) return null;
  const has = (list, value) => list === undefined || (Array.isArray(list) && list.includes(value));
  if (!has(doc.grant_types, "authorization_code") || !has(doc.response_types, "code")) return null;
  const methods = doc.token_endpoint_auth_methods_supported ?? [doc.token_endpoint_auth_method ?? "none"];
  if (!Array.isArray(methods) || !methods.includes("none")) return null;
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 20 || uris.some((u) => typeof u !== "string")) return null;
  if (typeof doc.client_name !== "string" || !doc.client_name.trim()) return null;
  return { name: doc.client_name.trim().slice(0, 60), redirectUris: uris };
}

async function fetchClient(clientId) {
  let res;
  let text;
  try {
    res = await fetch(clientId, {
      headers: { accept: "application/json" },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 500 || res.status === 429) throw new UnavailableError(`status ${res.status}`);
    if (res.status !== 200) {
      await res.body?.cancel();
      return null;
    }
    text = await readLimited(res);
  } catch (err) {
    throw new UnavailableError(err.message);
  }
  if (text === null) return null;
  try {
    return parseClientDocument(clientId, JSON.parse(text));
  } catch {
    return null;
  }
}

// → { clientId, name, redirectUris } / null（知らないアプリ・正しくない情報・読めない）
export async function getOauthClient(clientId) {
  if (!isAllowedClientId(clientId)) return null;
  const { rows } = await pool.query(
    `SELECT name, redirect_uris AS "redirectUris", fetched_at AS "fetchedAt" FROM oauth_clients WHERE client_id = $1`,
    [clientId]
  );
  const saved = rows[0] && { clientId, name: rows[0].name, redirectUris: rows[0].redirectUris };
  const age = rows[0] ? Date.now() - new Date(rows[0].fetchedAt).getTime() : Infinity;
  if (saved && age < FRESH_MS) return saved;
  let fresh;
  try {
    fresh = await fetchClient(clientId);
  } catch (err) {
    if (!(err instanceof UnavailableError)) throw err;
    console.error("OAuth のアプリの情報を読めませんでした:", err.message);
    return saved && age < STALE_MS ? saved : null;
  }
  if (!fresh) return null;
  await pool.query(
    `INSERT INTO oauth_clients (client_id, name, redirect_uris) VALUES ($1, $2, $3)
     ON CONFLICT (client_id) DO UPDATE SET name = $2, redirect_uris = $3, fetched_at = now()`,
    [clientId, fresh.name, fresh.redirectUris]
  );
  return { clientId, ...fresh };
}
