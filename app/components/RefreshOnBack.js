"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { waitForPendingSaves } from "./pendingSaves";

// ブラウザの「戻る / 進む」（iPhone のスワイプで戻るも）で開いた画面を、サーバーから読み直す。
// Next.js は「戻る」のとき、前に表示した画面をそのまま出すので、
// 学習したあとに一覧へ戻ると、今日の枚数が学習する前のまま残ってしまうため。
// Safari などが、ほかのサイトから戻ったときにページごと復元した場合（bfcache）も読み直す
export default function RefreshOnBack() {
  const router = useRouter();
  useEffect(() => {
    // Next.js が戻った先の画面に切り替えてから読み直す。学習の答えを保存している途中なら、終わってから
    const onPopState = () => setTimeout(() => waitForPendingSaves().then(() => router.refresh()), 0);
    const onPageShow = (e) => {
      if (e.persisted) router.refresh();
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [router]);
  return null;
}
