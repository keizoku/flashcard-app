import { handleTokenRequest } from "@/lib/oauth";

// コード・更新用のトークンを、新しいトークンに替える窓口（AI のアプリのサーバーが呼ぶ。Cookie は使わない）
const MAX_BODY_BYTES = 10_000;

const answer = (status, body) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", pragma: "no-cache" } });
const invalid = (description) => answer(400, { error: "invalid_request", error_description: description });

export async function POST(request) {
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return invalid("use application/x-www-form-urlencoded");
  // アプリの ID と秘密をヘッダーで送る方式は使わない
  if (request.headers.has("authorization")) {
    return Response.json(
      { error: "invalid_client", error_description: "client authentication is not supported" },
      { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Basic" } }
    );
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return invalid("body is too large");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return invalid("body is too large");
  const entries = [...new URLSearchParams(text)];
  const params = Object.fromEntries(entries);
  if (Object.keys(params).length !== entries.length) return invalid("duplicate parameter");
  const r = await handleTokenRequest(params);
  return answer(r.status, r.body);
}
