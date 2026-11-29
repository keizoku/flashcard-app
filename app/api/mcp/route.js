import { authenticateApiKey, takeRateLimit } from "@/lib/apiKeys";
import { handleMcpBody } from "@/lib/mcp";

// AI のアプリ（MCP のクライアント）の窓口。Authorization: Bearer <API の鍵> で、だれのデータかを決める。
// Cookie は使わない（middleware.js でも通す）。1回の POST に、JSON で1回答える
const MAX_BODY_BYTES = 100_000;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const rpcError = (status, code, message, headers) => json({ jsonrpc: "2.0", id: null, error: { code, message } }, status, headers);

export async function POST(request) {
  const auth = await authenticateApiKey(request.headers.get("authorization"));
  if (!auth) {
    return rpcError(401, -32001, "API の鍵がないか、正しくありません（アカウントの画面で作れます）", {
      "www-authenticate": 'Bearer realm="flashcard"',
    });
  }
  if (!(await takeRateLimit(auth.keyId))) {
    return rpcError(429, -32002, "呼び出しが多すぎます。1分ほど待ってください", { "retry-after": "60" });
  }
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
