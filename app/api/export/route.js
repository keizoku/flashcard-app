import { getCurrentUser } from "@/lib/auth";
import { exportRows, toAnki, toCsv } from "@/lib/exportCards";

// 自分のカードを書き出す。/api/export?format=csv または anki
export async function GET(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "ログインしてください" }, { status: 401 });
  const format = new URL(request.url).searchParams.get("format");
  if (format !== "csv" && format !== "anki") return Response.json({ error: "形式が正しくありません" }, { status: 400 });
  const rows = await exportRows(user.id);
  const date = new Date().toISOString().slice(0, 10);
  const [body, type, name] =
    format === "csv"
      ? [toCsv(rows), "text/csv; charset=utf-8", `flashcards-${date}.csv`]
      : [toAnki(rows), "text/plain; charset=utf-8", `flashcards-anki-${date}.txt`];
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
