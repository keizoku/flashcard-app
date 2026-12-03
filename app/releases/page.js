import Link from "next/link";
import { formatReleaseDate, RELEASE_NOTES } from "@/lib/releaseNotes";
import { APP_NAME } from "@/lib/appName";

export const metadata = {
  title: "新しくなったこと",
  description: `${APP_NAME}（イマージョン学習のための単語帳）で、新しく使えるようになった機能のお知らせです。`,
};

// リリースノート（/releases）。ログインしていなくても見られる。
// 中身は lib/releaseNotes.js
export default function ReleasesPage() {
  return (
    <main className="releases-page">
      <p className="back-link">
        <Link href="/">← トップへ</Link>
      </p>
      <h1>新しくなったこと</h1>
      <p className="note">新しく使えるようになった機能を、新しい順にお知らせします。</p>
      <ol className="release-list">
        {RELEASE_NOTES.map((r) => (
          <li key={`${r.date}-${r.title}`} className="release">
            <time dateTime={r.date}>{formatReleaseDate(r.date)}</time>
            <h2>{r.title}</h2>
            <p className="release-summary">{r.summary}</p>
            <ul>
              {r.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </main>
  );
}
