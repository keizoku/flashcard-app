import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { addLevelFit, sortByFit } from "@/lib/sharedFit";
import { listPublicDecks } from "@/lib/sharing";

export const dynamic = "force-dynamic";
export const metadata = { title: "みんなの単語帳" };

const dateText = (d) =>
  new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric" }).format(d);

// みんなのデッキ: 公開中のデッキの一覧。開くと中身を見て、自分のデッキに取り込める
// 並べ方: レベルに合う順（初め）か、新しい順（?sort=new）
export default async function SharedDecksPage({ searchParams } = {}) {
  const user = await requireUser();
  const byNew = (await searchParams)?.sort === "new";
  const withFit = await addLevelFit(await listPublicDecks(user.id), user.id);
  const decks = byNew ? withFit : sortByFit(withFit);

  return (
    <main>
      <h1>みんなの単語帳</h1>
      <p className="note">
        公開されている単語帳です。取り込むと、その時点のカードが自分の単語帳としてコピーされます（学習は最初から）。
        自分の単語帳を公開するときは、単語帳の「編集」から。
      </p>
      {decks.length > 0 && (
        <nav className="sort-links" aria-label="並べ方">
          並べ方:{" "}
          {byNew ? <Link href="/shared">レベルに合う順</Link> : <strong aria-current="page">レベルに合う順</strong>}
          {" ・ "}
          {byNew ? <strong aria-current="page">新しい順</strong> : <Link href="/shared?sort=new">新しい順</Link>}
          <span className="note small">
            （レベルに合う順: 字幕の文のうち、あなたの知らない語がちょうど1つの文が多い順）
          </span>
        </nav>
      )}
      {decks.length === 0 ? (
        <div className="empty-state">
          <p>まだ公開されている単語帳はありません。</p>
        </div>
      ) : (
        <ul className="decks shared-decks">
          {decks.map((d) => (
            <li key={d.id}>
              <Link href={`/shared/${d.id}`}>
                <span className="deck-main">
                  <span className="deck-name">{d.name}</span>
                  <span className="shared-meta">
                    {d.display_name} · {dateText(d.published_at)} 公開
                    {d.kind === "story" && " · 物語"}
                  </span>
                  {d.fit && (
                    <span className="shared-fit note small">
                      わかる文 {d.fit.understood}% ・ 知らない語が1つの文 {d.fit.oneUnknown}%
                    </span>
                  )}
                  {d.tags.length > 0 && (
                    <span className="deck-tags">
                      {d.tags.map((t) => (
                        <span key={t} className="tag-chip">
                          {t}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <span className="deck-count">
                  {d.is_mine ? <span className="shared-badge">自分の単語帳</span> : d.imported_deck_id && <span className="shared-badge">取り込みずみ</span>}
                  {d.card_count} 枚
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
