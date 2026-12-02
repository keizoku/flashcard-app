"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteConnectionAction } from "./actions";

// Claude と、API の鍵なしでつなぐ（OAuth。試作）。つなぎ方と、今の接続の一覧・解除
export default function Connections({ connections, mcpUrl, isPublic }) {
  const router = useRouter();
  const [error, setError] = useState(null);
  const day = (d) => (d ? new Date(d).toLocaleDateString("ja-JP") : "まだ使っていない");

  async function remove(c) {
    if (!window.confirm(`「${c.name}」との接続を解除します。すぐに、単語帳を読んだり書いたりできなくなります。`)) return;
    setError(null);
    const r = await deleteConnectionAction(c.id);
    if (r.error) setError(r.error);
    else router.refresh();
  }

  return (
    <div className="connections">
      <p className="note small">
        Claude に下の URL を登録すると、このアプリの許可の画面が開きます。鍵のコピーはいりません。
      </p>
      {connections.length > 0 && (
        <ul className="passkey-list">
          {connections.map((c) => (
            <li key={c.id}>
              <span>
                <strong>{c.name}</strong>
                <span className="note small">
                  つないだ日 {day(c.createdAt)}・最後に使った日 {day(c.lastUsedAt)}
                </span>
              </span>
              <button type="button" className="link-button danger" onClick={() => remove(c)}>
                接続を解除
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="note small">
        登録する URL: <code>{mcpUrl}</code>
      </p>
      {isPublic ? (
        <p className="note small">Claude の「コネクタ」の設定で、カスタムコネクタを追加して、この URL を入れます。</p>
      ) : (
        <p className="note small">
          これは手元の URL なので、Web 版・スマートフォンの Claude からはつなげません。このパソコンの Claude Code からだけつなげます。
        </p>
      )}
    </div>
  );
}
