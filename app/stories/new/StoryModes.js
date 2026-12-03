"use client";

import { useState } from "react";

// 物語の作り方を選ぶ: 覚えた単語から / キーワードから（1つ上のレベルの単語）
export default function StoryModes({ learned, keyword, initialMode = "learned" }) {
  const [mode, setMode] = useState(initialMode);
  return (
    <>
      <div className="choice-row story-modes" role="radiogroup" aria-label="物語の作り方">
        <label className="choice">
          <input type="radio" name="story-mode" checked={mode === "learned"} onChange={() => setMode("learned")} />
          覚えた単語から
        </label>
        <label className="choice">
          <input type="radio" name="story-mode" checked={mode === "keyword"} onChange={() => setMode("keyword")} />
          キーワードから（1つ上のレベルの単語を覚える）
        </label>
      </div>
      <div hidden={mode !== "learned"}>{learned}</div>
      <div hidden={mode !== "keyword"}>{keyword}</div>
    </>
  );
}
