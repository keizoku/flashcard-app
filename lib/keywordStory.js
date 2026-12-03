import "server-only";
import { idiomsInLevel } from "./idioms.js";
import { findLevel, LEVELS } from "./levels.js";
import { getWordState } from "./settings.js";
import { lemmasInRank, totalLemmas } from "./vocab.js";

// キーワードから作る物語: 利用者のレベルの「1つ上の段」の語を候補にして、
// 利用者が入れたキーワード（近未来 AIに追われる など）の物語を、チャット AI に書いてもらう。
// 新しい語だけが少し難しく、ほかは読める物語にする（イマージョン学習の「少しだけ難しいもの」）

// AI に渡す候補の数。この中から、テーマに合う語を AI に選んでもらう
export const CANDIDATE_WORDS = 80;
export const CANDIDATE_IDIOMS = 8;
// いちばん上のレベル（語彙数 12,000）より上の人は、ここまで先を1つ上の段にする
const TOP_STEP = 4000;
// 候補にする語の形（a〜z だけ、3文字以上）。短すぎる語は、略語や名前が多いため
const CANDIDATE_WORD = /^[a-z]{3,}$/;

// 1つ上の段: { from, to, label }。from〜to 番の語（原形の頻出順位）
//   いまの語彙数より大きい、いちばん近いレベルの語彙数までを1つ上の段にする
//   （英検2級 5,000 語 → 英検準1級の 5,001〜8,000 番）。いちばん上より上なら、4,000 語先まで
export function nextLevelBand({ levelKey, vocabSize }) {
  const from = vocabSize + 1;
  const sizes = [...new Set(LEVELS.filter((l) => l.vocabSize).map((l) => l.vocabSize))].sort((a, b) => a - b);
  const next = sizes.find((n) => n > vocabSize);
  const to = next ?? Math.min(vocabSize + TOP_STEP, totalLemmas());
  // 名前は、利用者と同じ種類（英検 / TOEIC）のレベルから選ぶ。語彙数を直接指定した人は英検
  const group = findLevel(levelKey)?.group;
  const sameGroup = group === "TOEIC" ? "TOEIC" : "英検";
  const level = next ? LEVELS.find((l) => l.group === sameGroup && l.vocabSize === next) : null;
  const range = `${from.toLocaleString()}〜${to.toLocaleString()} 番の単語`;
  return { from, to, label: level ? `${level.label}（${range}）` : `上位 ${range}` };
}

// 候補の語とイディオムを選ぶ。知っている語（「知ってる」・覚えた語）と、カードにして学習中の語は除く。
// random: テストで並びを決めたいときに渡す（ふだんは Math.random）
export async function pickKeywordCandidates(userId, settings, { random = Math.random } = {}) {
  const band = nextLevelBand(settings);
  const { knownWords, studyWords } = await getWordState(userId);
  const fresh = (w) => !knownWords.has(w) && !studyWords.has(w);
  const words = sample(
    lemmasInRank(band.from, band.to).filter((w) => CANDIDATE_WORD.test(w) && fresh(w)),
    CANDIDATE_WORDS,
    random
  ).sort();
  const idioms = sample(
    idiomsInLevel(settings.vocabSize, band.to).filter((i) => fresh(i.key)),
    CANDIDATE_IDIOMS,
    random
  ).sort((a, b) => a.key.localeCompare(b.key));
  return { band, words, idioms };
}

// list から n 個をランダムに選ぶ（list は変えない）
function sample(list, n, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}
