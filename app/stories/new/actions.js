"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { pickKeywordCandidates } from "@/lib/keywordStory";
import { parseAiSentences } from "@/lib/sentences";
import { createStoryDeck, getWordPool, usedStoryWords } from "@/lib/story";
import { buildKeywordStoryPrompt, buildStoryPrompt, STORY_LENGTHS } from "@/lib/storyPrompt";

const MAX_WORDS = 40;
// キーワードから作る物語の候補（語とイディオム）の数の上限
const MAX_CANDIDATES = 100;
const MAX_KEYWORDS_LENGTH = 100;
const WORD = /^[a-z]+(?:[' -][a-z]+)*$/;

// 画面から戻ってきた語のリストを、正しい形のものだけにする
function cleanWords(words, max) {
  return (Array.isArray(words) ? words : [])
    .map((w) => String(w).toLowerCase())
    .filter((w) => WORD.test(w) && w.length <= 80)
    .slice(0, max);
}

// 条件に合う語を選んで、物語のプロンプトを作る
export async function makeStoryPrompt({ source, deckId, count, length, theme }) {
  const user = await requireUser();
  const src = ["learned", "learning", "both"].includes(source) ? source : "learned";
  const deck = Number(deckId) > 0 ? Number(deckId) : null;
  const n = Math.min(Math.max(Number(count) || 15, 3), MAX_WORDS);
  const pool = await getWordPool(user.id, { source: src, deckId: deck });
  if (pool.length === 0) {
    return { error: "条件に合う語がありません。「学習中の語」や「両方」も試してください" };
  }
  // 毎回ちがう組み合わせになるよう、ランダムに選ぶ
  const words = [...pool].sort(() => Math.random() - 0.5).slice(0, n).sort();
  const settings = await getSettings(user.id);
  const prompt = buildStoryPrompt({
    words,
    levelLabel: `${settings.levelLabel}（約 ${settings.vocabSize.toLocaleString()} 語）`,
    length: STORY_LENGTHS[length] ? length : "medium",
    theme: String(theme ?? "").trim().slice(0, 100),
  });
  return { error: null, prompt, words, poolSize: pool.length };
}

// 物語の答えを取り込んで、新しいデッキを作る
export async function createStory({ answer, words }) {
  const user = await requireUser();
  const text = String(answer ?? "");
  if (!text.trim()) return { error: "AI の答えを貼り付けてください" };
  if (text.length > 100_000) return { error: "貼り付けたテキストが長すぎます" };
  const list = cleanWords(words, MAX_WORDS);
  if (list.length === 0) return { error: "先にプロンプトを作ってください" };

  const r = await createStoryDeck(user.id, { answer: text, words: list });
  if (r.error) return r;
  revalidatePath("/");
  redirect(`/decks/${r.deckId}`);
}

// ---- キーワードから作る物語（1つ上の段の語を使う） ------------------------------
// キーワードと、1つ上の段の候補の語で、物語のプロンプトを作る
export async function makeKeywordStoryPrompt({ keywords, length }) {
  const user = await requireUser();
  const text = String(keywords ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { error: "キーワードを入れてください（例: 近未来 AIに追われる 人間が弱者）" };
  if (text.length > MAX_KEYWORDS_LENGTH) return { error: `キーワードは ${MAX_KEYWORDS_LENGTH} 文字までにしてください` };
  const settings = await getSettings(user.id);
  const { band, words, idioms } = await pickKeywordCandidates(user.id, settings);
  if (words.length + idioms.length === 0) {
    return { error: "1つ上のレベルの単語が見つかりませんでした。設定でレベルを確かめてください" };
  }
  const len = STORY_LENGTHS[length] ? length : "medium";
  const prompt = buildKeywordStoryPrompt({
    keywords: text,
    words,
    idioms,
    levelLabel: `${settings.levelLabel}（約 ${settings.vocabSize.toLocaleString()} 語）`,
    nextLabel: band.label,
    length: len,
  });
  return { error: null, prompt, candidates: [...words, ...idioms.map((i) => i.key)], band };
}

// キーワードの物語の答えを取り込む。候補のうち、物語で使われた語だけをカードにする
export async function createKeywordStory({ answer, candidates }) {
  const user = await requireUser();
  const text = String(answer ?? "");
  if (!text.trim()) return { error: "AI の答えを貼り付けてください" };
  if (text.length > 100_000) return { error: "貼り付けたテキストが長すぎます" };
  const list = cleanWords(candidates, MAX_CANDIDATES);
  if (list.length === 0) return { error: "先にプロンプトを作ってください" };
  if (parseAiSentences(text).length === 0) {
    return { error: "「[1] 英文」の形の行が見つかりませんでした。AI の答えをそのまま貼り付けてください" };
  }
  const used = usedStoryWords(text, list);
  if (used.length === 0) {
    return { error: "候補の単語が、物語の中に見つかりませんでした。AI の答えをそのまま貼り付けてください" };
  }

  const r = await createStoryDeck(user.id, { answer: text, words: used });
  if (r.error) return r;
  revalidatePath("/");
  redirect(`/decks/${r.deckId}`);
}
