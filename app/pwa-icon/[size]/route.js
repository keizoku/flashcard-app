import { ImageResponse } from "next/og";

// ホーム画面に追加したときのアイコン（/pwa-icon/192 など）。画像のファイルを置かず、その場で描く
const SIZES = new Set([180, 192, 512]);

export async function GET(request, { params }) {
  const size = Number((await params).size);
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#1f1f1f",
        }}
      >
        <div
          style={{
            width: "62%",
            height: "46%",
            background: "#ffffff",
            borderRadius: size * 0.06,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#1f1f1f",
            fontSize: size * 0.24,
            fontWeight: 700,
          }}
        >
          Aa
        </div>
      </div>
    ),
    { width: size, height: size }
  );
}
