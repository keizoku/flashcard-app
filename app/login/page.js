import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/app/auth/AuthForms";
import { PasskeyLoginButton } from "@/app/auth/PasskeyButtons";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "ログイン" };

export default async function LoginPage({ searchParams }) {
  if (await getCurrentUser()) redirect("/");
  const { next, deleted } = await searchParams;
  return (
    <main className="auth-page">
      {deleted === "1" && (
        <p className="notice" role="status">
          アカウントを削除しました。これまで使っていただき、ありがとうございました。
        </p>
      )}
      <h1>ログイン</h1>
      <p className="note">前からお使いの方（メールアドレスで登録した方）は、そのメールアドレスが ID です。</p>
      <LoginForm next={typeof next === "string" ? next : ""} />
      <PasskeyLoginButton next={typeof next === "string" ? next : ""} />
      <ul className="auth-links">
        <li>
          はじめての方は <Link href="/signup">新規登録</Link>
        </li>
        <li>
          <Link href="/forgot-password">パスワードを忘れた</Link>
        </li>
        <li>
          アカウントを作らずに <Link href="/try">1日だけ試す</Link>
        </li>
      </ul>
    </main>
  );
}
