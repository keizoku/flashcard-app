import { protectedResourceMetadata } from "@/lib/oauth";

// 窓口のパス（/api/mcp）を後ろに付けた URL。AI のアプリは、こちらを先に読む（中身は同じ）
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(protectedResourceMetadata());
}
