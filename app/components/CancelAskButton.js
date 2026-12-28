"use client";

import { useState } from "react";

// 「AI に頼む」をやめるボタン。頼むボタンと同じ場所に入れ替わって出るので、続けて押しても依頼が消えないように、
// 押したら確かめる。最初に押した場所の近くには、消えないほう（このまま待つ）を先に置く
export default function CancelAskButton({ disabled, onCancel }) {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button type="button" className="secondary-button" onClick={() => setAsking(true)} disabled={disabled}>
        頼むのをやめる
      </button>
    );
  }
  return (
    <>
      <span className="cancel-ask" role="status">
        まだ保存されていない依頼を取り消しますか？
      </span>
      <button type="button" onClick={() => setAsking(false)}>
        このまま待つ
      </button>
      <button
        type="button"
        className="secondary-button"
        onClick={() => {
          setAsking(false);
          onCancel();
        }}
        disabled={disabled}
      >
        依頼を取り消す
      </button>
    </>
  );
}
