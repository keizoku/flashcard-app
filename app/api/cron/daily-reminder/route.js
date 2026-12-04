import { sendDailyReminders } from "@/lib/push";

// 毎日のお知らせを送る。Vercel の Cron が1日1回（日本時間の夕方）呼ぶ（vercel.json）。
// 送り先ごとに1日1回までしか送らないので、だれが何回呼んでも、お知らせが増えることはない
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await sendDailyReminders());
}
