import Link from "next/link";
import { logout } from "@/app/auth/actions";
import RefreshOnBack from "@/app/components/RefreshOnBack";
import { isAdmin } from "@/lib/admin";
import { getCurrentUser } from "@/lib/auth";
import { guestHoursLeft } from "@/lib/guest";
import "./globals.css";
import { APP_NAME } from "@/lib/appName";

export const metadata = {
  // 画面ごとの題名のあとに、アプリの名前を付ける（「設定 | イマージョン単語帳」）
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: "イマージョン学習のための単語帳。YouTube の字幕から、ちょうどいい1語を拾って覚えるアプリ",
  // ホーム画面に追加したとき（iPhone）のアイコンと、アプリのように開く設定
  icons: { apple: "/pwa-icon/180" },
  appleWebApp: { capable: true, title: "単語帳", statusBarStyle: "default" },
};

export default async function RootLayout({ children }) {
  const user = await getCurrentUser();
  return (
    <html lang="ja">
      <body>
        {/* 「戻る」で開いた画面を読み直す（学習したあとの今日の枚数などを最新にする） */}
        <RefreshOnBack />
        <header className="site-header">
          <nav>
            <Link href="/" className="brand">{APP_NAME}</Link>
            <div className="nav-links">
              {user?.guestExpiresAt ? (
                <>
                  <Link href="/shared">みんなの単語帳</Link>
                  <Link href="/stats">統計</Link>
                  <Link href="/settings">設定</Link>
                  <Link href="/settings?tab=account" className="nav-guest" title="おためし中。期限が来ると、アカウントごと削除されます">
                    おためし中（あと {guestHoursLeft(user.guestExpiresAt)} 時間）
                  </Link>
                </>
              ) : user ? (
                <>
                  <Link href="/shared">みんなの単語帳</Link>
                  <Link href="/stats">統計</Link>
                  {/* レベル・読み上げ・アカウント・AI とのつなぎを、1つの「設定」にまとめる。
                      ログインの ID も表示名も出さない（画面を人に見られても大丈夫なように。何の画面かもわかりやすい） */}
                  <Link href="/settings">設定</Link>
                  {/* 管理者（ADMIN_USERNAMES の人）にだけ出す */}
                  {isAdmin(user) && <Link href="/admin">管理</Link>}
                  <form action={logout} className="nav-logout">
                    <button type="submit">ログアウト</button>
                  </form>
                </>
              ) : (
                <>
                  <Link href="/login">ログイン</Link>
                  <Link href="/signup">新規登録</Link>
                  <Link href="/try">登録せずに試す</Link>
                </>
              )}
            </div>
          </nav>
        </header>
        {children}
        {/* どの画面にも、無料・実験中であることと、利用規約へのリンクを出す */}
        <footer className="site-footer">
          <span>無料・実験中のサービスです。何も保証しません。</span>
          <Link href="/releases">新しくなったこと</Link>
          <Link href="/requests">機能の要望</Link>
          <Link href="/terms">利用規約</Link>
        </footer>
      </body>
    </html>
  );
}
