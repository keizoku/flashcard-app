"use client";

import { startTransition, useActionState } from "react";
import { saveScheduler } from "./actions";

// 復習の間隔の決め方
export default function SchedulerForm({ value }) {
  const [state, formAction, pending] = useActionState(saveScheduler, { error: null, saved: false });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(() => formAction(new FormData(e.currentTarget)));
      }}
      className="add-form"
    >
      <fieldset className="field">
        <legend className="sr-only">復習の間隔の決め方</legend>
        <label className="choice">
          <input type="radio" name="scheduler" value="fixed" defaultChecked={value === "fixed"} />
          決まった間隔（1日 → 3日 → 1週間 → 2週間 → 1か月 → 2か月）
        </label>
        <label className="choice">
          <input type="radio" name="scheduler" value="fsrs" defaultChecked={value === "fsrs"} />
          カードごとに合わせる（FSRS。試作）
        </label>
      </fieldset>
      <p className="note small">
        「カードごとに合わせる」は、カードごとの答えの記録から、忘れかけるころ（思い出せる確率が 90% くらい）に出します。
        覚えやすいカードは間隔が早く延び、苦手なカードは短くなるので、同じだけ覚えるのに復習の回数を減らせます。
        切り替えると、次に答えたときから新しい間隔になります。
      </p>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.saved && !pending && <p className="success" role="status">保存しました</p>}
      <button type="submit" disabled={pending}>
        {pending ? "保存中…" : "決め方を保存"}
      </button>
    </form>
  );
}
