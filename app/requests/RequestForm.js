"use client";

import { useActionState, useState } from "react";
import {
  MAX_REQUEST_TEXT,
  REQUEST_CATEGORIES,
  REQUEST_DEVICES,
  REQUEST_IMPORTANCE,
  REQUEST_KINDS,
} from "@/lib/featureRequestOptions";
import { submitFeatureRequest } from "./actions";

// 機能の要望のフォーム。読む人が分けやすいよう、選ぶところを先に、文は短く2つだけ
export default function RequestForm() {
  const [state, action, pending] = useActionState(submitFeatureRequest, { error: null, sent: 0 });
  // 「別の要望も出す」を押したときの送った数。これより多く送ったら、お礼を出す
  const [seen, setSeen] = useState(0);

  if (state.sent > seen) {
    return (
      <div className="request-done" role="status">
        <p className="request-done-title">要望を受け付けました。ありがとうございます。</p>
        <p className="note">
          いただいた要望は、ほかの方の要望とまとめて、次に作る機能を決めるのに使います。
          一つ一つにお返事はできませんが、作った機能は「新しくなったこと」でお知らせします。
        </p>
        <button type="button" onClick={() => setSeen(state.sent)}>
          別の要望も出す
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="request-form">
      <fieldset>
        <legend>1. 何についての要望ですか？</legend>
        <select name="category" required defaultValue="">
          <option value="" disabled>
            選んでください
          </option>
          {REQUEST_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset>
        <legend>2. どんな要望ですか？</legend>
        {REQUEST_KINDS.map((k) => (
          <label key={k.value} className="request-choice">
            <input type="radio" name="kind" value={k.value} required />
            {k.label}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>3. どんなときに困りますか？</legend>
        <p className="note small">「〜しているとき、〜できなくて困る」の形で、短く書いてください。</p>
        <textarea
          name="situation"
          required
          maxLength={MAX_REQUEST_TEXT}
          rows={3}
          placeholder="例: 記憶テストをしているとき、前のカードに戻れなくて困る"
        />
      </fieldset>

      <fieldset>
        <legend>4. どうなるとうれしいですか？</legend>
        <p className="note small">「〜できるとうれしい」の形で、短く書いてください。</p>
        <textarea
          name="wish"
          required
          maxLength={MAX_REQUEST_TEXT}
          rows={3}
          placeholder="例: ← のボタンで、ひとつ前のカードに戻れるとうれしい"
        />
      </fieldset>

      <fieldset>
        <legend>5. どのくらい大事ですか？</legend>
        {REQUEST_IMPORTANCE.map((i) => (
          <label key={i.value} className="request-choice">
            <input type="radio" name="importance" value={i.value} required />
            {i.label}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>6. 使っている端末（いくつでも・なくてもよい）</legend>
        <div className="request-devices">
          {REQUEST_DEVICES.map((d) => (
            <label key={d.value} className="request-choice">
              <input type="checkbox" name="devices" value={d.value} />
              {d.label}
            </label>
          ))}
        </div>
      </fieldset>

      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending}>
        {pending ? "送っています…" : "要望を送る"}
      </button>
    </form>
  );
}
