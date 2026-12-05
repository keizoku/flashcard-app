import { touchActivity } from "@/lib/accountLifecycle";
import { authenticateApiKey, takeRateLimit } from "@/lib/apiKeys";
import { handleMcpBody } from "@/lib/mcp";
import { authenticateAccessToken, resourceMetadataUrl, takeConnectionRate } from "@/lib/oauth";

// AI のアプリ（MCP のクライアント）の窓口。Authorization: Bearer <API の鍵か、OAuth のトークン> で、だれのデータかを決める。
// Cookie は使わない（middleware.js でも通す）。1回の POST に、JSON で1回答える
const MAX_BODY_BYTES = 100_000;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const rpcError = (status, code, message, headers) => json({ jsonrpc: "2.0", id: null, error: { code, message } }, status, headers);

export async function POST(request) {
  const authorization = request.headers.get("authorization");
  const auth = (await authenticateApiKey(authorization)) ?? (await authenticateAccessToken(authorization));
  if (!auth) {
    // resource_metadata を見て、AI のアプリが許可の画面を開く
    const invalid = authorization ? 'error="invalid_token", ' : "";
    return rpcError(401, -32001, "つなぐ許可がないか、期限が切れています。つなぎ直すか、設定の画面で API の鍵を作ってください", {
      "www-authenticate": `Bearer realm="flashcard", ${invalid}resource_metadata="${resourceMetadataUrl()}", scope="flashcard"`,
    });
  }
  if (!(await (auth.keyId ? takeRateLimit(auth.keyId) : takeConnectionRate(auth.connectionId)))) {
    return rpcError(429, -32002, "呼び出しが多すぎます。1分ほど待ってください", { "retry-after": "60" });
  }
  // AI のアプリから使ったときも「使った」とみなす（6か月使わないと、アカウントを消すため）
  await touchActivity(auth.user.id);
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return rpcError(413, -32600, "送られた内容が大きすぎます");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return rpcError(400, -32700, "JSON として読めません");
  }
  const out = await handleMcpBody(auth.user, body);
  // 通知だけのときは、答える中身がない
  if (out === null) return new Response(null, { status: 202 });
  return json(out);
}

// サーバーから送る流れ（SSE）は使わない
export function GET() {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}
