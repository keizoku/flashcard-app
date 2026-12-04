import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getWeakCards, WEAK_LIMIT } from "@/lib/weakCards";
import StudySession from "@/app/decks/[id]/study/StudySession";

export const dynamic = "force-dynamic";
export const metadata = { title: "苦手なカード" };

// 苦手なカード（「覚えていない」を押したことのあるカード）だけを、単語帳をまたいで学習する
export default async function WeakStudyPage() {
  const user = await requireUser();
  const cards = await getWeakCards(user.id);
  return (
    <main>
      <p className="back-link">
        <Link href="/stats">← 統計</Link>
      </p>
      {cards.length === 0 ? (
        <div className="study-empty">
          <h1>苦手なカードはまだありません</h1>
          <p className="note">学習で「覚えていない」を押したカードが、ここに集まります。</p>
        </div>
      ) : (
        <>
          <p className="note small">
            苦手なカード（「覚えていない」を押したことのあるカード）を、多い順に {WEAK_LIMIT} 枚まで出します。答えは、ふだんの学習と同じように記録します。
          </p>
          <StudySession deckId={null} cards={cards} studyAll backHref="/stats" backLabel="統計に戻る" />
        </>
      )}
    </main>
  );
}
