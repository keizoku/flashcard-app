"use client";

import { startTransition, useActionState, useState } from "react";
import { saveNewPerDay } from "./actions";

// 1日に新しく出すカードの枚数（単語帳ごと）。choices の null は上限なし
export default function NewPerDayForm({ value, choices }) {
  const [state, formAction, pending] = useActionState(saveNewPerDay, { error: null, saved: false });
  const [selected, setSelected] = useState(value === null ? "none" : String(value));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(() => formAction(new FormData(e.currentTarget)));
      }}
      className="add-form"
    >
      <label>
        1日に新しく出すカード（単語帳ごと）
        <select name="newPerDay" value={selected} onChange={(e) => setSelected(e.target.value)}>
          {choices.map((c) => (
            <option key={c ?? "none"} value={c ?? "none"}>
              {c === null ? "上限なし" : `${c} 枚まで`}
            </option>
          ))}
        </select>
      </label>
      <p className="note small">
        まだ学習していないカードを、1日にこの枚数まで出します。期限が来た復習のカードは、枚数に関係なく全部出します。
        まとめてカードを入れても、数日後に復習が山にならないようにするためです。
      </p>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.saved && !pending && <p className="success" role="status">保存しました</p>}
      <button type="submit" disabled={pending}>
        {pending ? "保存中…" : "枚数を保存"}
      </button>
    </form>
  );
}
