"use client";

import { useState, useTransition } from "react";
import PromptBox from "@/app/components/PromptBox";
import { createKeywordStory, makeKeywordStoryPrompt } from "./actions";

const LENGTHS = [
  { key: "short", label: "短め（約150語）" },
  { key: "medium", label: "ふつう（約300語）" },
  { key: "long", label: "長め（約500語）" },
];

// キーワードから物語を作る。いまのレベルの1つ上の段の単語を候補にして、
// キーワードに合う語を AI に選んで使ってもらう。答えを貼ると、使われた語がカードになる
export default function KeywordStoryForm({ levelLabel, nextLabel }) {
  const [keywords, setKeywords] = useState("");
  const [length, setLength] = useState("medium");
  const [result, setResult] = useState(null); // { prompt, candidates }
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState(null);
  const [pending, startTransition] = useTransition();

  function makePrompt() {
    setError(null);
    startTransition(async () => {
      const r = await makeKeywordStoryPrompt({ keywords, length });
      if (r.error) setError(r.error);
      else setResult(r);
    });
  }

  function create() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await createKeywordStory({ answer, candidates: result.candidates });
        if (r?.error) setError(r.error);
      } catch {
        setError("単語帳を作れませんでした。ページを再読み込みしてから、もう一度試してください");
      }
    });
  }

  return (
    <>
      <div className="add-form">
        <p className="note">
          いまのレベル: <strong>{levelLabel}</strong>
          <br />
          物語で覚える単語: <strong>{nextLabel}</strong>から、キーワードに合うものを AI が選びます。
          それ以外は、いまのレベルで読める単語で書いてもらいます。
        </p>
        <label>
          キーワード
          <input
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            placeholder="例: 近未来 AIに追われる 人間が弱者"
            maxLength={100}
          />
        </label>
        <div className="field">
          <span className="field-label">長さ</span>
          <div className="choice-row">
            {LENGTHS.map((l) => (
              <label key={l.key} className="choice">
                <input type="radio" name="keyword-length" checked={length === l.key} onChange={() => setLength(l.key)} />
                {l.label}
              </label>
            ))}
          </div>
        </div>
        <button type="button" onClick={makePrompt} disabled={pending || !keywords.trim()}>
          {pending && !result ? "作成中…" : result ? "単語を選び直してプロンプトを作り直す" : "プロンプトを作る"}
        </button>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {result && (
        <section className="ai-panel">
          <ol className="steps">
            <li>
              プロンプトをコピーして、
              <a href="https://claude.ai/new" target="_blank" rel="noreferrer">
                claude.ai
              </a>
              などのチャット AI に貼り付けて送信します（候補の単語 {result.candidates.length} 語から、AI が選んで使います）。
              <PromptBox text={result.prompt} />
            </li>
            <li>
              AI の答え（「タイトル:」と「[1] 英文」の行）をコピーして、ここに貼り付けます。
              <textarea
                className="ai-answer"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={8}
                placeholder={"タイトル: ...\n[1] ...\n訳: ...\n語句: ..."}
              />
            </li>
            <li>
              <button type="button" onClick={create} disabled={pending || !answer.trim()}>
                {pending && answer ? "作成中…" : "物語の単語帳を作る"}
              </button>
            </li>
          </ol>
        </section>
      )}
    </>
  );
}
