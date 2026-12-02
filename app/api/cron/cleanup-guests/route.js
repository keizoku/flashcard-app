import { forgetRequestIps } from "@/lib/featureRequests";
import { deleteExpiredGuests } from "@/lib/guest";
import { cleanupOauth } from "@/lib/oauth";

// 期限の過ぎたおためしユーザーを、アカウントごと削除する。Vercel の Cron が1日1回呼ぶ（vercel.json）。
// ついでに、1日たった機能の要望の接続元のハッシュと、期限の切れた AI のアプリとの接続も消す。
// 期限の過ぎた人を消すだけなので、だれが何回呼んでも困ることはない（合言葉はいらない）
export const dynamic = "force-dynamic";

export async function GET() {
  const deleted = await deleteExpiredGuests();
  const forgotten = await forgetRequestIps();
  const disconnected = await cleanupOauth();
  return Response.json({ deleted, forgotten, disconnected });
}
