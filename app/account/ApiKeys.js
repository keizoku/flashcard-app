"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { createApiKeyAction, deleteApiKeyAction } from "./actions";
import { APP_NAME } from "@/lib/appName";

// API の鍵（AI のアプリとつなぐ）。作る・一覧・消す。鍵は作ったときに一度だけ見せる
export default function ApiKeys({ keys, mcpUrl, maxKeys, maxNameLength }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(createApiKeyAction, { error: null, key: null });
  const [error, setError] = useState(null);
  const day = (d) => (d ? new Date(d).toLocaleDateString("ja-JP") : "まだ使っていない");

  async function remove(k) {
    if (!window.confirm(`鍵「${k.name}」を削除します。この鍵を使っている AI のアプリからは、読めなくなります。`)) return;
    setError(null);
    const r = await deleteApiKeyAction(k.id);
    if (r.error) setError(r.error);
    else router.refresh();
  }

  return (
    <div className="api-keys">
      <p className="note small">
        Claude などの AI のアプリから、あなたの単語帳とカードを読めるようにします。
        AI に「今日のカードを読み上げて」「クイズを出して」などと頼めます。
        クイズの結果（覚えている / 覚えていない）は、記憶テストで答えたのと同じように記録できます。
        カードの中身は、単語帳の画面で「AI に頼む」を押したカードの、空いている解説だけを書けます（試作）。
      </p>
      {keys.length > 0 && (
        <ul className="passkey-list">
          {keys.map((k) => (
            <li key={k.id}>
              <span>
                <strong>{k.name}</strong>
                <span className="note small">
                  {k.keyPrefix}…・作った日 {day(k.createdAt)}・最後に使った日 {day(k.lastUsedAt)}
                </span>
              </span>
              <button type="button" className="link-button danger" onClick={() => remove(k)}>
                削除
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
      {state.key ? (
        <div className="recovery-code" role="status">
          <p>
            <strong>API の鍵</strong>（今だけ表示します。AI のアプリの設定に貼り付けてください）
          </p>
          <p className="api-key-value" aria-label="API の鍵">
            {state.key}
          </p>
          <p className="note small">
            この鍵を知っている人は、あなたの単語帳を読めます。人に見せないでください。なくしたら、削除して作り直します。
          </p>
          <ConnectHelp mcpUrl={mcpUrl} apiKey={state.key} />
        </div>
      ) : keys.length < maxKeys ? (
        <form action={action} className="add-form">
          <label>
            鍵の名前（どの AI のアプリで使うか）
            <input name="name" type="text" maxLength={maxNameLength} placeholder="例: Claude Desktop" />
          </label>
          <label className="check-label">
            <input type="checkbox" name="understand" required />
            <span>
              つないだ AI のアプリ（このアプリとは別の会社のサービス）に単語帳・カードの内容が渡り、そのアプリからクイズの結果を記録できることを確かめました
            </span>
          </label>
          {state.error && (
            <p className="error" role="alert">
              {state.error}
            </p>
          )}
          <button type="submit" disabled={pending}>
            {pending ? "作成中…" : "API の鍵を作る"}
          </button>
        </form>
      ) : (
        <p className="note small">鍵は {maxKeys} 個までです。新しく作るときは、使っていない鍵を削除してください。</p>
      )}
      {!state.key && (
        <details className="terms-details">
          <summary>AI のアプリでのつなぎ方</summary>
          <ConnectHelp mcpUrl={mcpUrl} apiKey="（作った API の鍵）" />
        </details>
      )}
    </div>
  );
}

// つなぎ方（Claude Code と Claude Desktop の例）
function ConnectHelp({ mcpUrl, apiKey }) {
  const desktop = JSON.stringify(
    {
      mcpServers: {
        flashcard: { command: "npx", args: ["-y", "mcp-remote", mcpUrl, "--header", `Authorization: Bearer ${apiKey}`] },
      },
    },
    null,
    2
  );
  return (
    <div className="connect-help">
      <p className="note small">
        MCP サーバーの URL: <code>{mcpUrl}</code>（認証は <code>Authorization: Bearer 鍵</code>）
      </p>
      <p className="note small">Claude Code（ターミナルで1回実行）:</p>
      <pre className="code-block">{`claude mcp add --transport http flashcard ${mcpUrl} --header "Authorization: Bearer ${apiKey}"`}</pre>
      <p className="note small">Claude Desktop（設定 → 開発者 → 構成を編集 で開くファイルに足す。Node.js が要る）:</p>
      <pre className="code-block">{desktop}</pre>
      <p className="note small">つないだら、AI に「{APP_NAME}の今日のカードを、例文だけ読み上げてクイズにして」などと頼みます。</p>
    </div>
  );
}
