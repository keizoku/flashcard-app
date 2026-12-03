import Link from "next/link";
import RequestForm from "./RequestForm";
import { APP_NAME } from "@/lib/appName";

export const metadata = {
  title: "機能の要望",
  description: `${APP_NAME}に、ほしい機能・直してほしいところを送れます。`,
};

// 機能の要望（/requests）。ログインしていなくても出せる。
// 返事はしない（吸い上げのための仕組み）ので、そのことを最初に伝える
export default function RequestsPage() {
  return (
    <main className="requests-page">
      <p className="back-link">
        <Link href="/">← トップへ</Link>
      </p>
      <h1>機能の要望</h1>
      <p className="note">
        「こんな機能がほしい」「ここが使いにくい」を教えてください。選ぶところに答えて、短い文を2つ書くだけです（1分ほど）。
      </p>
      <ul className="request-notes">
        <li>一つ一つにお返事はしません。いただいた要望はまとめて読み、次に作る機能を決めるのに使います。</li>
        <li>作った機能は、<Link href="/releases">新しくなったこと</Link>でお知らせします。</li>
        <li>名前やメールアドレスなど、個人がわかることは書かないでください。</li>
      </ul>
      <RequestForm />
    </main>
  );
}
