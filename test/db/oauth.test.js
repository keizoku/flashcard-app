import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { deleteConnectionAction } from "@/app/account/actions";
import { agreeToTerms } from "@/app/agree/actions";
import { GET as resourceRoot } from "@/app/.well-known/oauth-protected-resource/route";
import { GET as resourceMcp } from "@/app/.well-known/oauth-protected-resource/api/mcp/route";
import { GET as serverMeta } from "@/app/.well-known/oauth-authorization-server/route";
import { POST as mcpPost } from "@/app/api/mcp/route";
import { askAi } from "@/app/decks/[id]/aiRequestActions";
import { decideConnection } from "@/app/oauth/authorize/actions";
import AuthorizePage from "@/app/oauth/authorize/page";
import { POST as tokenPost } from "@/app/oauth/token/route";
import { RATE_LIMIT_PER_MINUTE } from "@/lib/apiKeys";
import { pool } from "@/lib/db";
import {
  callbackUrl,
  checkAuthorizeRequest,
  cleanupOauth,
  hasAiConnection,
  listConnections,
  MAX_CONNECTIONS,
} from "@/lib/oauth";
import { getOauthClient, isAllowedClientId, parseClientDocument, redirectUriAllowed } from "@/lib/oauthClients";
import { safeNext } from "@/lib/safeNext";
import { middleware } from "@/middleware";
import { createCard, createDeck, createUser, formData, loginAs, logoutCookie, resetDb, runAction } from "../helpers.js";

// Claude と API の鍵なしでつなぐ（OAuth）。外のサービスにはつながず、アプリの情報は偽物の fetch で返す

const CLIENT = "https://claude.ai/oauth/claude-code-client-metadata";
const WEB = "https://claude.ai/api/mcp/auth_callback";
const LOCAL = "http://localhost:51234/callback";
const ORIGIN = "http://localhost:3000";
const RESOURCE = `${ORIGIN}/api/mcp`;
const DOC = {
  client_id: CLIENT,
  client_name: "Claude Code",
  redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback", WEB],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};
const authParams = (challenge, extra = {}) => ({
  response_type: "code",
  client_id: CLIENT,
  redirect_uri: WEB,
  code_challenge: challenge,
  code_challenge_method: "S256",
  resource: RESOURCE,
  state: "st&=1",
  ...extra,
});
async function token(fields, { headers = {}, body } = {}) {
  const res = await tokenPost(
    new Request(`${ORIGIN}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
      body: body ?? new URLSearchParams(fields).toString(),
    })
  );
  return { status: res.status, headers: res.headers, body: await res.json() };
}
const decide = (user, params, decision = "allow") =>
  runAction(decideConnection(formData({ ...params, user: String(user.id), decision })));

// 許可して、コードを受け取る
async function getCode(user, { redirect = WEB } = {}) {
  await loginAs(user);
  const { verifier, challenge } = pkce();
  const r = await decide(user, authParams(challenge, { redirect_uri: redirect }));
  const url = new URL(r.redirectTo);
  return {
    url,
    fields: {
      grant_type: "authorization_code",
      client_id: CLIENT,
      redirect_uri: redirect,
      code: url.searchParams.get("code"),
      code_verifier: verifier,
      resource: RESOURCE,
    },
  };
}
const connect = async (user) => (await token((await getCode(user)).fields)).body;
const refresh = (t, extra = {}) => token({ grant_type: "refresh_token", client_id: CLIENT, refresh_token: t, ...extra });

const mcp = (accessToken, name = "list_decks", args = {}) =>
  mcpPost(
    new Request(RESOURCE, {
      method: "POST",
      headers: { "content-type": "application/json", ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    })
  );

let me, other, fetchMock;
beforeEach(async () => {
  await resetDb();
  vi.stubEnv("APP_URL", ORIGIN);
  fetchMock = vi.fn(async () => Response.json(DOC));
  vi.stubGlobal("fetch", fetchMock);
  me = await createUser({ username: "me" });
  other = await createUser({ username: "other" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("OAuth: 見つけ方とアプリの情報", () => {
  test("OA-01 許可のもらい方の情報を返す（2か所の resource と、S256・none・CIMD・iss）。鍵もトークンもない呼び出しは 401 で、その場所を教える", async () => {
    for (const get of [resourceRoot, resourceMcp]) {
      expect(await get().json()).toMatchObject({ resource: RESOURCE, authorization_servers: [ORIGIN] });
    }
    expect(await serverMeta().json()).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
    const none = await mcp(null);
    expect(none.status).toBe(401);
    const where = `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`;
    expect(none.headers.get("www-authenticate")).toContain(where);
    const bad = await mcp("fca_unknown");
    expect(bad.status).toBe(401);
    expect(bad.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });

  test("OA-02 アプリの情報は claude.ai だけから読む。ほかの URL・読み替えられる URL・決めた所以外の戻り先は通さない（このパソコンの中だけポートは自由）", async () => {
    for (const id of [
      "https://evil.example/client", "http://claude.ai/oauth/x", "https://claude.ai.evil.example/x", "https://claude.ai@evil.example/x",
      "https://claude.ai:8443/x", "https://claude.ai/", "https://claude.ai/a/../b", "https://claude.ai/x?y=1", "https://claude.ai/x#y",
      "http://169.254.169.254/latest", undefined, ["https://claude.ai/x"],
    ]) {
      expect(isAllowedClientId(id)).toBe(false);
      expect(await getOauthClient(id)).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    const uris = DOC.redirect_uris;
    for (const ok of [WEB, LOCAL, "http://127.0.0.1:9/callback", "http://localhost/callback"]) expect(redirectUriAllowed(ok, uris)).toBe(true);
    for (const ng of [
      `${WEB}/`, `${WEB}?a=1`, "https://claude.ai.evil.example/api/mcp/auth_callback", "https://localhost:1/callback",
      "http://localhost:1/other", "http://localhost:1/callback?x", "http://localhost:99999/callback", "http://localhost:1@evil.example/callback",
      "http://localhost.evil.example/callback", "http://127.0.0.2/callback", "javascript:alert(1)", undefined, [WEB],
    ]) {
      expect(redirectUriAllowed(ng, uris)).toBe(false);
    }
    // 情報に書いてあっても、決めた所以外には戻らない。決めた所でも、情報に書いてなければ戻らない
    expect(redirectUriAllowed("https://evil.example/cb", ["https://evil.example/cb"])).toBe(false);
    expect(redirectUriAllowed(WEB, ["http://localhost/callback"])).toBe(false);
  });

  test("OA-03 アプリの情報を確かめる（client_id が同じ・秘密を使わない など）。転送・大きすぎるものは読まない", async () => {
    expect(parseClientDocument(CLIENT, DOC)).toEqual({ name: "Claude Code", redirectUris: DOC.redirect_uris });
    for (const extra of [
      { client_id: `${CLIENT}2` }, { client_secret: "x" }, { grant_types: ["implicit"] }, { response_types: ["token"] },
      { token_endpoint_auth_method: "client_secret_post" }, { token_endpoint_auth_methods_supported: ["private_key_jwt"] },
      { redirect_uris: [] }, { redirect_uris: [1] }, { client_name: "" },
    ]) {
      expect(parseClientDocument(CLIENT, { ...DOC, ...extra })).toBeNull();
    }
    expect(parseClientDocument(CLIENT, null)).toBeNull();

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    expect(await getOauthClient(CLIENT)).toBeNull();
    expect(fetchMock).toHaveBeenLastCalledWith(CLIENT, expect.objectContaining({ redirect: "manual" }));
    fetchMock.mockResolvedValueOnce(Response.json({ ...DOC, pad: "x".repeat(6000) }));
    expect(await getOauthClient(CLIENT)).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response("<html>"));
    expect(await getOauthClient(CLIENT)).toBeNull();
    expect((await pool.query("SELECT 1 FROM oauth_clients")).rowCount).toBe(0); // まちがいは控えない
  });

  test("OA-04 アプリの情報は1日控える。つながらないときは7日前までの控えを使い、正しくない情報に変わったら使わない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await getOauthClient(CLIENT);
    await getOauthClient(CLIENT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const age = (days) => pool.query("UPDATE oauth_clients SET fetched_at = now() - make_interval(days => $1)", [days]);
    await age(2);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect((await getOauthClient(CLIENT)).name).toBe("Claude Code");
    fetchMock.mockResolvedValueOnce(Response.json({ ...DOC, client_id: "https://claude.ai/other" }));
    expect(await getOauthClient(CLIENT)).toBeNull();
    await age(8);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect(await getOauthClient(CLIENT)).toBeNull();
  });
});

describe("OAuth: 許可", () => {
  test("OA-05 アプリか戻る先が正しくなければ、アプリに戻らず画面に出す。ほかのまちがいは、state と iss を付けてアプリに知らせる", async () => {
    const { challenge } = pkce();
    for (const extra of [{ client_id: "https://evil.example/c" }, { redirect_uri: "https://evil.example/cb" }, { redirect_uri: [WEB, WEB] }]) {
      const r = await checkAuthorizeRequest(authParams(challenge, extra));
      expect(r.error).toBeTruthy();
      expect(r.redirectTo).toBeUndefined();
    }
    for (const [extra, code] of [
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge: undefined }, "invalid_request"],
      [{ code_challenge: "short" }, "invalid_request"],
      [{ resource: undefined }, "invalid_target"],
      [{ resource: "https://other.example/api/mcp" }, "invalid_target"],
      [{ scope: ["a", "b"] }, "invalid_request"],
    ]) {
      const url = new URL((await checkAuthorizeRequest(authParams(challenge, extra))).redirectTo);
      expect(url.origin + url.pathname).toBe(WEB);
      expect(Object.fromEntries(url.searchParams)).toMatchObject({ error: code, state: "st&=1", iss: ORIGIN });
    }
    const { request } = await checkAuthorizeRequest(authParams(challenge, { redirect_uri: LOCAL }));
    expect(callbackUrl(request, { code: "x" })).toBe(`${LOCAL}?code=x&state=st%26%3D1&iss=${encodeURIComponent(ORIGIN)}`);
  });

  test("OA-06 許可の画面: 相手・戻る先・ログイン中の ID・できることを出す。ログイン・規約への同意が要れば、終わったらここに戻る。おためし中は使えない", async () => {
    const { challenge } = pkce();
    const open = (params) => runAction(AuthorizePage({ searchParams: Promise.resolve(params) }));
    const params = authParams(challenge, { redirect_uri: LOCAL, extra: "x" });
    const toLogin = new URL((await open(params)).redirectTo, ORIGIN);
    expect(toLogin.pathname).toBe("/login");
    const back = new URL(safeNext(toLogin.searchParams.get("next")), ORIGIN);
    expect(back.pathname).toBe("/oauth/authorize");
    expect(Object.fromEntries(back.searchParams)).toEqual(authParams(challenge, { redirect_uri: LOCAL }));

    const old = await createUser({ username: "old", agreed: false });
    await loginAs(old);
    const toAgree = new URL((await open(params)).redirectTo, ORIGIN);
    expect(toAgree.pathname).toBe("/agree");
    const agreed = await runAction(agreeToTerms(null, formData({ terms: "on", next: toAgree.searchParams.get("next") })));
    expect(agreed.redirectTo).toBe(back.pathname + back.search);

    logoutCookie();
    await loginAs(me);
    const html = JSON.stringify((await open(params)).result);
    for (const text of ["claude.ai", "Claude Code", "localhost:51234", "今、自分で Claude Code から", "内容は、AI の会社に渡ります", "いつでも解除"]) {
      expect(html).toContain(text);
    }
    expect((await open(authParams(challenge, { resource: "x" }))).redirectTo).toContain("error=invalid_target");

    await pool.query("UPDATE users SET guest_expires_at = now() + interval '1 hour' WHERE id = $1", [me.id]);
    logoutCookie();
    await loginAs(me);
    const guest = await open(params);
    expect(guest.result.props.message).toContain("おためし中");
    expect((await decide(me, params)).redirectTo).toContain("/oauth/authorize?");
    expect((await pool.query("SELECT 1 FROM oauth_codes")).rowCount).toBe(0);
  });

  test("OA-07 許可しない・別の人に変わった・ログインしていない・値が書き換えられたときは、コードを渡さない", async () => {
    const { challenge } = pkce();
    const params = authParams(challenge);
    expect((await decide(me, params)).redirectTo).toMatch(/^\/oauth\/authorize\?/); // ログインしていない
    await loginAs(other);
    expect((await decide(me, params)).redirectTo).toMatch(/^\/oauth\/authorize\?/); // 画面を出したのは me
    logoutCookie();
    await loginAs(me);
    const denied = new URL((await decide(me, params, "deny")).redirectTo);
    expect(Object.fromEntries(denied.searchParams)).toEqual({ error: "access_denied", state: "st&=1", iss: ORIGIN });
    expect((await decide(me, { ...params, redirect_uri: "https://evil.example/cb" })).redirectTo).toMatch(/^\/oauth\/authorize\?/);
    expect((await decide(me, { ...params, resource: "x" })).redirectTo).toContain("error=invalid_target");
    expect((await pool.query("SELECT 1 FROM oauth_codes")).rowCount).toBe(0);
  });

  test("OA-08 ログイン・同意のあとの戻り先は、このアプリの中だけ（ブラウザが読み飛ばす文字を使った外の URL も通さない）", () => {
    for (const ok of ["/", "/decks/1?a=b", "/oauth/authorize?redirect_uri=https%3A%2F%2Fclaude.ai"]) expect(safeNext(ok)).toBe(ok);
    for (const ng of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example", "evil", "", null, undefined, ["/a"]]) {
      expect(safeNext(ng)).toBe("/");
    }
  });

  test("OA-09 情報とトークンの窓口は、ログインしていなくても通す。許可の画面は、頼まれた内容を付けてログイン画面へ送る", () => {
    const go = (path) => {
      const url = new URL(path, ORIGIN);
      url.clone = () => new URL(url);
      return middleware({ nextUrl: url, cookies: { has: () => false } }).headers.get("location");
    };
    for (const p of ["/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-authorization-server", "/oauth/token"]) {
      expect(go(p)).toBeNull();
    }
    const to = new URL(go("/oauth/authorize?client_id=a&state=b"));
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("next")).toBe("/oauth/authorize?client_id=a&state=b");
  });
});

describe("OAuth: トークン", () => {
  test("OA-10 許可 → コード → トークン → 自分の単語帳だけを読める。コードとトークンは、DB にハッシュだけを残す。答えは控えさせない", async () => {
    await createDeck(me.id, { name: "わたしの" });
    await createDeck(other.id, { name: "ほかの人の" });
    const { url, fields } = await getCode(me, { redirect: LOCAL });
    expect(url.origin + url.pathname).toBe(LOCAL);
    expect(url.searchParams.get("iss")).toBe(ORIGIN);
    const r = await token(fields);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.body).toEqual({
      access_token: expect.stringMatching(/^fca_/),
      refresh_token: expect.stringMatching(/^fcr_/),
      token_type: "Bearer",
      expires_in: 3600,
      scope: "flashcard",
    });
    const decks = (await (await mcp(r.body.access_token)).json()).result.structuredContent.decks;
    expect(decks.map((d) => d.name)).toEqual(["わたしの"]);
    expect((await mcp(r.body.refresh_token)).status).toBe(401); // 更新用のトークンでは読めない

    const saved = JSON.stringify([
      (await pool.query("SELECT * FROM oauth_codes")).rows,
      (await pool.query("SELECT * FROM oauth_tokens")).rows,
    ]);
    for (const secret of [fields.code, fields.code_verifier, r.body.access_token, r.body.refresh_token]) expect(saved).not.toContain(secret);
  });

  test("OA-11 コードは、許可を頼んだアプリ・戻る先・PKCE の値が同じときだけ使える。期限が切れたら使えない", async () => {
    const { fields } = await getCode(me);
    for (const extra of [
      { code: "fcc_x" },
      { client_id: "https://claude.ai/other" },
      { redirect_uri: LOCAL },
      { code_verifier: pkce().verifier },
    ]) {
      const r = await token({ ...fields, ...extra });
      expect([r.status, r.body.error]).toEqual([400, "invalid_grant"]);
    }
    expect((await token({ ...fields, code_verifier: "short" })).body.error).toBe("invalid_request");
    expect((await token({ ...fields, resource: "https://other.example" })).body.error).toBe("invalid_target");
    await pool.query("UPDATE oauth_codes SET expires_at = now() - interval '1 second'");
    expect((await token(fields)).body.error).toBe("invalid_grant");
    expect((await pool.query("SELECT 1 FROM oauth_connections")).rowCount).toBe(0);
  });

  test("OA-12 コードは1回だけ使える（同時に送られても1回）。もう一度使われたら、そのコードでできた接続を消す", async () => {
    const { fields } = await getCode(me);
    const rs = await Promise.all([token(fields), token(fields)]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 400]);
    const ok = rs.find((r) => r.status === 200).body;
    expect((await mcp(ok.access_token)).status).toBe(401);
    expect((await refresh(ok.refresh_token)).body.error).toBe("invalid_grant");
    expect(await listConnections(me.id)).toEqual([]);

    // PKCE の値を知らない人がコードを送り直しても、接続は消えない
    const second = await getCode(me);
    const t = (await token(second.fields)).body;
    await token({ ...second.fields, code_verifier: pkce().verifier });
    expect((await mcp(t.access_token)).status).toBe(200);
  });

  test("OA-13 更新用のトークンは使うたびに替わる。30秒以内の送り直しは通し、そのあとに前のものが使われたら接続ごと消す", async () => {
    const first = await connect(me);
    expect((await refresh(first.refresh_token, { client_id: "https://claude.ai/other" })).body.error).toBe("invalid_grant");
    expect((await refresh(first.access_token)).body.error).toBe("invalid_grant");
    const rs = await Promise.all([refresh(first.refresh_token), refresh(first.refresh_token)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    const next = rs[0].body;
    expect(next.refresh_token).not.toBe(first.refresh_token);
    expect((await mcp(next.access_token)).status).toBe(200);
    expect(await listConnections(me.id)).toHaveLength(1);

    await pool.query("UPDATE oauth_tokens SET used_at = used_at - interval '1 minute' WHERE used_at IS NOT NULL");
    expect((await refresh(first.refresh_token)).body.error).toBe("invalid_grant");
    expect((await mcp(next.access_token)).status).toBe(401);
    expect((await refresh(next.refresh_token)).body.error).toBe("invalid_grant");
  });

  test("OA-14 期限の切れたトークン・別の接続先のトークン・規約に同意していない人・おためしの人のトークンは使えない", async () => {
    const t = await connect(me);
    const both = async () => [(await mcp(t.access_token)).status, (await refresh(t.refresh_token)).status];
    vi.stubEnv("APP_URL", "https://other.example");
    expect(await both()).toEqual([401, 400]);
    vi.stubEnv("APP_URL", ORIGIN);
    await pool.query("UPDATE users SET terms_version = NULL WHERE id = $1", [me.id]);
    expect(await both()).toEqual([401, 400]);
    await pool.query("UPDATE users SET terms_version = 1, guest_expires_at = now() + interval '1 hour' WHERE id = $1", [me.id]);
    expect(await both()).toEqual([401, 400]);
    await pool.query("UPDATE users SET guest_expires_at = NULL WHERE id = $1", [me.id]);
    expect((await mcp(t.access_token)).status).toBe(200);
    await pool.query("UPDATE oauth_tokens SET expires_at = now() - interval '1 second'");
    expect(await both()).toEqual([401, 400]);
  });

  test("OA-15 トークンの窓口は、フォームの形だけを受け取る。秘密・同じ名前が2つ・大きすぎるもの・知らない種類は断る", async () => {
    const json = { headers: { "content-type": "application/json" }, body: "{}" };
    expect((await token({}, json)).body.error).toBe("invalid_request");
    expect(await token({}, { headers: { authorization: "Basic eDp5" } })).toMatchObject({ status: 401, body: { error: "invalid_client" } });
    expect((await token({ client_id: CLIENT, client_secret: "x" })).body.error).toBe("invalid_client");
    expect((await token({}, { body: "client_id=a&client_id=b" })).body.error).toBe("invalid_request");
    expect((await token({}, { body: `x=${"a".repeat(10_001)}` })).body.error).toBe("invalid_request");
    expect((await token({ grant_type: "refresh_token" })).body.error).toBe("invalid_request");
    expect((await token({ grant_type: "password", client_id: CLIENT })).body.error).toBe("unsupported_grant_type");
    expect((await refresh("")).body.error).toBe("invalid_request");
  });
});

describe("OAuth: 接続", () => {
  test("OA-16 自分の接続だけを見て、解除できる。解除すると、すぐに使えなくなる。ログインしていなければログイン画面へ", async () => {
    const t = await connect(me);
    const [c] = await listConnections(me.id);
    expect(c).toMatchObject({ name: "Claude Code", lastUsedAt: null });
    expect(await listConnections(other.id)).toEqual([]);

    logoutCookie();
    expect((await runAction(deleteConnectionAction(c.id))).redirectTo).toContain("/login");
    await loginAs(other);
    expect((await deleteConnectionAction(c.id)).error).toBe("見つかりません");
    expect((await deleteConnectionAction(99999999999)).error).toBe("見つかりません");
    expect((await mcp(t.access_token)).status).toBe(200);
    expect((await listConnections(me.id))[0].lastUsedAt).not.toBeNull();

    logoutCookie();
    await loginAs(me);
    expect(await deleteConnectionAction(c.id)).toEqual({ error: null });
    expect((await mcp(t.access_token)).status).toBe(401);
    expect((await refresh(t.refresh_token)).body.error).toBe("invalid_grant");
  });

  test("OA-17 1つの接続で1分に60回まで。ほかの接続には響かない。接続は1人10個までで、長く使っていないものから消す", async () => {
    const a = await connect(me);
    const b = await connect(other);
    await pool.query(
      "UPDATE oauth_connections SET rate_window = date_trunc('minute', now()), rate_count = $1 WHERE user_id = $2",
      [RATE_LIMIT_PER_MINUTE, me.id]
    );
    expect((await mcp(a.access_token)).status).toBe(429);
    expect((await mcp(b.access_token)).status).toBe(200);
    await pool.query("UPDATE oauth_connections SET rate_window = rate_window - interval '1 minute' WHERE user_id = $1", [me.id]);
    expect((await mcp(a.access_token)).status).toBe(200);

    await pool.query("UPDATE oauth_connections SET last_used_at = now() - interval '1 day' WHERE user_id = $1", [me.id]);
    for (let i = 0; i < MAX_CONNECTIONS; i++) await connect(me);
    expect(await listConnections(me.id)).toHaveLength(MAX_CONNECTIONS);
    expect((await mcp(a.access_token)).status).toBe(401);
    expect(await listConnections(other.id)).toHaveLength(1);
  });

  test("OA-18 API の鍵がなくても、つないでいれば「AI に頼む」を使い、頼んだカードを受け取れる。片付けは、期限の切れた接続だけを消す", async () => {
    const deck = await createDeck(me.id);
    const card = await createCard(deck, { front: "Hello." });
    await loginAs(me);
    expect((await askAi(deck)).error).toContain("つないでください");
    const t = await connect(me);
    const b = await connect(other);
    await loginAs(me);
    expect(await askAi(deck)).toEqual({ error: null, requested: 1 });
    const got = async (x) => (await (await mcp(x, "get_ai_requests")).json()).result.structuredContent.cards.map((c) => c.card_id);
    expect(await got(t.access_token)).toEqual([card]);
    expect(await got(b.access_token)).toEqual([]);

    expect(await cleanupOauth()).toBe(0);
    await pool.query(
      `UPDATE oauth_tokens SET expires_at = now() - interval '1 second'
       WHERE connection_id IN (SELECT id FROM oauth_connections WHERE user_id = $1)`,
      [me.id]
    );
    expect(await hasAiConnection(me.id)).toBe(false);
    expect(await cleanupOauth()).toBe(1);
    expect(await listConnections(other.id)).toHaveLength(1);
    await pool.query("UPDATE oauth_codes SET expires_at = now() - interval '2 days'");
    await cleanupOauth();
    expect((await pool.query("SELECT 1 FROM oauth_codes")).rowCount).toBe(0);
  });
});
