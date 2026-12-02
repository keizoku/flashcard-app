import { permanentRedirect } from "next/navigation";

// 設定の画面は「設定」（/settings）にまとめた。前のリンク・ブックマークのために転送する
export default function AccountPage() {
  permanentRedirect("/settings?tab=account");
}
