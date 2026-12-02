"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { aiStatus, askAi, cancelAi } from "./aiRequestActions";

const PHRASE = "flashcard の AI 待ちを片付けて";
const POLL_MS = 5000;

// カードの解説を、つないだ AI のアプリに頼む（試作）。AI のアプリとつないでいる人（API の鍵か、OAuth の接続がある人）にだけ出す。
// このアプリから AI は動かせないので、頼んだあとに AI へ送る一言を出し、保存されたら画面を新しくする
export default function AiRequestPanel({ deckId, missingCount, pendingCount, doneCount, maxCards }) {
  const router = useRouter();
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, startTransition] = useTransition();
  const canAsk = Math.min(maxCards, Math.max(0, missingCount - pendingCount));

  useEffect(() => {
    if (pendingCount === 0) return undefined;
    let stopped = false;
    let checking = false;
    const timer = setInterval(async () => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const s = await aiStatus(deckId);
        if (!stopped && !s.error && (s.pending !== pendingCount || s.done !== doneCount)) router.refresh();
      } catch {
        // つながらないときは、次の回にもう一度確かめる
      } finally {
        checking = false;
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [deckId, pendingCount, doneCount, router]);

  function run(action) {
    setError(null);
    setCopied(false);
    startTransition(async () => {
      const r = await action(deckId);
      if (r.error) setError(r.error);
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(PHRASE);
      setCopied(true);
    } catch {
      setError("コピーできませんでした。文字を選んでコピーしてください");
    }
  }

  return (
    <section className="ai-request" aria-labelledby="ai-request-title">
      <h2 id="ai-request-title">
        AI に解説を頼む <span className="badge">試作</span>
      </h2>
      {pendingCount > 0 && (
        <>
          <p role="status">
            <strong>AI 待ち {pendingCount} 枚</strong>
          </p>
          <p className="note small">つないだ AI のアプリに、次の一言を送ってください。保存されると、この画面に出ます。</p>
          <p className="ai-request-phrase">
            <code>{PHRASE}</code>
            <button type="button" className="secondary-button" onClick={copy}>
              {copied ? "コピーしました" : "コピー"}
            </button>
          </p>
        </>
      )}
      {doneCount > 0 && <p className="success">この24時間に、AI が {doneCount} 枚の解説を保存しました。</p>}
      {canAsk > 0 && (
        <p className="note small">
          例文・和訳・覚えたい語が、つないだ AI の会社に渡ります。空いている項目だけを埋め、今ある内容は変えません。
        </p>
      )}
      <p className="form-buttons">
        {canAsk > 0 && (
          <button type="button" onClick={() => run(askAi)} disabled={busy}>
            {canAsk} 枚を AI に頼む
          </button>
        )}
        {pendingCount > 0 && (
          <button type="button" className="secondary-button" onClick={() => run(cancelAi)} disabled={busy}>
            頼むのをやめる
          </button>
        )}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
