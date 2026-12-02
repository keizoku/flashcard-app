"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { askAiTranscript, cancelAiTranscript, transcriptAiStatus } from "./actions";

const PHRASE = "flashcard の AI 待ちを片付けて";
const POLL_MS = 5000;

// 字幕を文に整えることを、つないだ AI のアプリに頼む（試作）。AI のアプリとつないでいる人にだけ出す。
// 全部の回がそろったら onDone を呼ぶ（文を探し直す）
export default function TranscriptAiPanel({ deckId, initialStatus, onDone }) {
  const [status, setStatus] = useState(initialStatus);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, startTransition] = useTransition();
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    if (!status.pending) return undefined;
    let stopped = false;
    let checking = false;
    const timer = setInterval(async () => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const s = await transcriptAiStatus(deckId);
        if (stopped || s.error) return;
        setStatus(s);
        if (!s.pending && s.done) doneRef.current();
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
  }, [deckId, status.pending]);

  function run(action) {
    setError(null);
    setCopied(false);
    startTransition(async () => {
      const r = await action(deckId);
      if (r.error) setError(r.error);
      else setStatus(r);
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
    <section className="ai-request" aria-labelledby="transcript-ai-title">
      <h2 id="transcript-ai-title">
        字幕の整えを AI に頼む <span className="badge">試作</span>
      </h2>
      {status.pending ? (
        <>
          <p role="status">
            <strong>
              AI 待ち（{status.parts} 回分のうち {status.partsDone} 回分が済み）
            </strong>
          </p>
          <p className="note small">つないだ AI のアプリに、次の一言を送ってください。全部そろうと、文を自動で探し直します。</p>
          <p className="ai-request-phrase">
            <code>{PHRASE}</code>
            <button type="button" className="secondary-button" onClick={copy}>
              {copied ? "コピーしました" : "コピー"}
            </button>
          </p>
        </>
      ) : (
        <>
          {status.done && <p className="success">この24時間に、AI が整えた文を保存しました。</p>}
          <p className="note small">
            字幕が、つないだ AI の会社に渡ります。整えた文は、貼り付けて取り込んだときと同じに使われます
            （登録済みのカードの例文・和訳も新しくなります）。
          </p>
        </>
      )}
      <p className="form-buttons">
        {status.pending ? (
          <button type="button" className="secondary-button" onClick={() => run(cancelAiTranscript)} disabled={busy}>
            頼むのをやめる
          </button>
        ) : (
          <button type="button" onClick={() => run(askAiTranscript)} disabled={busy}>
            {status.done ? "もう一度 AI に頼む" : "字幕の整えを AI に頼む"}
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
