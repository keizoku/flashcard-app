import { authorizationServerMetadata } from "@/lib/oauth";

// AI のアプリが読む情報: 許可の画面とトークンの窓口の URL、使える方式（RFC 8414）
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(authorizationServerMetadata());
}
