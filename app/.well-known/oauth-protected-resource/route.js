import { protectedResourceMetadata } from "@/lib/oauth";

// AI のアプリが最初に読む情報: /api/mcp を使うには、どこで許可をもらえばよいか（RFC 9728）
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(protectedResourceMetadata());
}
