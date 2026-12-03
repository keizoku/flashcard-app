import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { nextLevelBand } from "@/lib/keywordStory";
import { getSettings } from "@/lib/settings";
import { getWordPoolCounts } from "@/lib/story";
import KeywordStoryForm from "./KeywordStoryForm";
import StoryForm from "./StoryForm";
import StoryModes from "./StoryModes";

export const dynamic = "force-dynamic";
export const metadata = { title: "物語を作る" };

// 物語を作る: 覚えた単語から / キーワードから（いまのレベルの1つ上の単語）の2つ。
// ?mode=keyword でキーワードのほうを開く
export default async function NewStoryPage({ searchParams } = {}) {
  const user = await requireUser();
  const counts = await getWordPoolCounts(user.id);
  const { rows: decks } = await pool.query("SELECT id, name FROM decks WHERE user_id = $1 AND kind = 'video' ORDER BY id", [
    user.id,
  ]);
  const settings = await getSettings(user.id);
  const band = nextLevelBand(settings);
  const mode = (await searchParams)?.mode === "keyword" ? "keyword" : "learned";
  return (
    <main>
      <p className="back-link">
        <Link href="/">← 単語帳の一覧</Link>
      </p>
      <h1>物語を作る</h1>
      <p className="note">
        チャット AI に短い物語を書いてもらい、新しい単語帳にします。
        覚えた単語を別の文脈でもう一度見て定着させるか、好きなキーワードの物語で、1つ上のレベルの単語を覚えるかを選べます。
      </p>
      <StoryModes
        initialMode={mode}
        learned={<StoryForm counts={counts} decks={decks} />}
        keyword={
          <KeywordStoryForm
            levelLabel={`${settings.levelLabel}（上位 ${settings.vocabSize.toLocaleString()} 語）`}
            nextLabel={band.label}
          />
        }
      />
    </main>
  );
}
