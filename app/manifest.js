import { APP_NAME } from "@/lib/appName";

// ホーム画面に追加したとき（PWA）の名前・アイコン・色
export default function manifest() {
  return {
    name: APP_NAME,
    short_name: "単語帳",
    description: "YouTube の字幕から、英文の暗記カードを作る",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f7f5",
    theme_color: "#1f1f1f",
    lang: "ja",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
    ],
  };
}
