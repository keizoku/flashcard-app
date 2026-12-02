import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AUTHORIZE_PARAMS, checkAuthorizeRequest } from "@/lib/oauth";
import { isLoopbackRedirect } from "@/lib/oauthClients";
import { needsTermsAgreement } from "@/lib/terms";
import { decideConnection } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI のアプリとの接続 | フラッシュカード", referrer: "same-origin" };

// AI のアプリ（Claude）から来た人に、つないでよいかを聞く。
// ログインや規約への同意が必要なときは、終わったらここに戻る
export default async function AuthorizePage({ searchParams }) {
  const query = await searchParams;
  const params = Object.fromEntries(AUTHORIZE_PARAMS.filter((k) => query[k] !== undefined).map((k) => [k, query[k]]));
  const here = `/oauth/authorize?${new URLSearchParams(
    Object.entries(params).flatMap(([k, v]) => [v].flat().map((x) => [k, x]))
  )}`;

  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(here)}`);
  if (needsTermsAgreement(user)) redirect(`/agree?next=${encodeURIComponent(here)}`);
  if (user.guestExpiresAt) {
    return <Problem message="おためし中は、AI のアプリとつなげません。新規登録したアカウントでログインしてから、もう一度つないでください。" />;
  }

  const checked = await checkAuthorizeRequest(params);
  if (checked.error) return <Problem message={checked.error} />;
  if (checked.redirectTo) redirect(checked.redirectTo);

  const { client, redirectUri } = checked.request;
  const local = isLoopbackRedirect(redirectUri);
  return (
    <main className="auth-page oauth-page">
      <h1>AI のアプリとつなぎますか？</h1>
      <p>
        <strong>{new URL(client.clientId).host}</strong> の「{client.name}」が、あなたの単語帳を使う許可を求めています。
      </p>
      <dl className="oauth-facts">
        <dt>ログイン中の ID</dt>
        <dd>{user.username}</dd>
        <dt>許可したあとに戻る先</dt>
        <dd>
          {new URL(redirectUri).host}
          {local && "（このパソコンの中のアプリ）"}
        </dd>
      </dl>
      {local && (
        <p className="error" role="note">
          このパソコンの中のアプリに戻ります。<strong>今、自分で Claude Code からつなごうとしたときだけ</strong>許可してください。
        </p>
      )}
      <h2>許可すると、できること</h2>
      <ul>
        <li>あなたの単語帳とカードを読む（内容は、AI の会社に渡ります）</li>
        <li>クイズの結果を、記憶テストの結果として記録する・取り消す</li>
        <li>「AI に頼む」を押したカードの、空いている解説を書く</li>
      </ul>
      <p className="note small">
        単語帳やカードを作る・消す、今ある解説を書きかえる、パスワードなどを見ることはできません。
        つないだあとは、アカウントの画面でいつでも解除できます。
      </p>
      <form action={decideConnection}>
        {Object.entries(params).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <input type="hidden" name="user" value={user.id} />
        <p className="form-buttons">
          <button type="submit" name="decision" value="allow">
            許可してつなぐ
          </button>
          <button type="submit" name="decision" value="deny" className="secondary-button">
            許可しない
          </button>
        </p>
      </form>
    </main>
  );
}

function Problem({ message }) {
  return (
    <main className="auth-page">
      <h1>つなげませんでした</h1>
      <p className="error" role="alert">
        {message}
      </p>
      <p>
        <Link href="/">単語帳の一覧へ</Link>
      </p>
    </main>
  );
}
