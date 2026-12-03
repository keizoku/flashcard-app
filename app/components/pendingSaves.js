"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// 画面の裏で送っている保存（学習の答え・取り消し）を覚えておき、終わるまで待てるようにする。
// 学習の画面は、答えを保存し終わる前に次のカードへ進む。そのまま単語帳の画面や一覧へ移ると、
// 保存より先に移った先の画面を読み込んでしまい、今日の枚数が減っていないように見えるため
const pending = new Set();
// 待つのはここまで（保存が止まってしまっても、画面を移れなくならないように）
const MAX_WAIT_MS = 10_000;

// 保存の Promise を覚える。終わったら（失敗しても）消す
export function trackSave(promise) {
  pending.add(promise);
  const done = () => pending.delete(promise);
  promise.then(done, done);
  return promise;
}

export function hasPendingSaves() {
  return pending.size > 0;
}

// 今送っている保存が全部終わるまで待つ（取り消しなど、待っている間に増えた保存も待つ）
export async function waitForPendingSaves() {
  const deadline = Date.now() + MAX_WAIT_MS;
  while (pending.size > 0 && Date.now() < deadline) {
    const timeout = new Promise((r) => setTimeout(r, deadline - Date.now()));
    await Promise.race([Promise.allSettled([...pending]), timeout]);
  }
}

// この画面にいる間、アプリの中のリンク（ヘッダー・「← 単語帳」など）を押したら、
// 保存が終わってから移る。保存がなければ、ふだんどおりに移る
export function useWaitForSavesOnLeave() {
  const router = useRouter();
  useEffect(() => {
    function onClick(e) {
      if (!hasPendingSaves()) return;
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      // Next.js のリンクより先に止めて、保存が終わってから移る
      e.preventDefault();
      e.stopPropagation();
      document.body.classList.add("saving-wait");
      waitForPendingSaves().then(() => {
        document.body.classList.remove("saving-wait");
        router.push(url.pathname + url.search + url.hash);
      });
    }
    // 捕まえる段階（capture）で見る。Next.js のリンクの処理より先に動くように
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [router]);
}
