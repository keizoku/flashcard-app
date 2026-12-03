import "server-only";
import { displayTarget } from "./format.js";

export const STORY_LENGTHS = {
  short: { label: "短め（約150語）", words: 150 },
  medium: { label: "ふつう（約300語）", words: 300 },
  long: { label: "長め（約500語）", words: 500 },
};

// 覚えた単語を使った物語を、チャット AI に書いてもらうプロンプト
export function buildStoryPrompt({ words, levelLabel, length, theme }) {
  const len = STORY_LENGTHS[length] ?? STORY_LENGTHS.medium;
  const list = words.map((w) => `- ${displayTarget(w).replace(/〜/g, "...")}`).join("\n");
  return `あなたは英語学習者のための物語を書く作家です。
学習者が最近覚えた単語・イディオムを、自然な文脈の中で何度も目にして記憶に定着させるための、短い英語の物語を書いてください。

# 条件
- 長さ: ${len.label}
- 下の「使う語句」を、できるだけすべて、物語の中で自然に使う（活用形は自由。1つの語句を2回以上使ってもよい）
- それ以外の単語は、学習者のレベル「${levelLabel}」で無理なく読めるものにする
- 会話文を入れてもよい。読んで楽しい、筋のある物語にする
${theme ? `- テーマ・設定: ${theme}\n` : ""}
# 使う語句
${list}

# 出力の形式
説明やあいさつは書かず、次の形式だけを、コードブロックの中に出力してください。
- 1行目に「タイトル:」で、物語の英語のタイトル
- その後、1文ずつ「[番号] 英文」の行。番号は 1 から順に付ける
- 各文の次の行に「訳:」で、自然な日本語訳
- その次の行に「語句:」で、その文で使った「使う語句」を、
  「文の中の形 = 品詞「この文での意味」【訳の中で対応する部分】」の形で「 / 」で区切って並べる。
  【 】の中は、「訳:」の文から、その語句に当たる部分をそのまま抜き出す。使っていなければ「語句:」の行は省く

\`\`\`
タイトル: The Last Signal
[1] Maya had always been skeptical of the rumors about the old radio tower.
訳: マヤは、古い電波塔のうわさにずっと懐疑的だった。
語句: skeptical = 形容詞「懐疑的な」【懐疑的】
[2] But one night, she decided to bite the bullet and climb it.
訳: しかしある夜、彼女は覚悟を決めて、それに登ることにした。
語句: bite the bullet = イディオム「覚悟してやる」【覚悟を決めて】
\`\`\``;
}

// キーワードから作る物語で、使ってもらう語の数（長さごと）
export const KEYWORD_STORY_PICKS = { short: 8, medium: 12, long: 16 };

// キーワードから作る物語（1つ上の段の語を使う）を、チャット AI に書いてもらうプロンプト。
// 候補の中から、キーワードに合う語を AI に選んでもらう（ランダムな語をそのまま使うと、話に合わず不自然になるため）
//   words: 候補の語（原形）、idioms: 候補のイディオム [{ key }]、levelLabel: いまのレベル、nextLabel: 1つ上の段
export function buildKeywordStoryPrompt({ keywords, words, idioms = [], levelLabel, nextLabel, length }) {
  const len = STORY_LENGTHS[length] ?? STORY_LENGTHS.medium;
  const picks = KEYWORD_STORY_PICKS[length] ?? KEYWORD_STORY_PICKS.medium;
  const list = [...words, ...idioms.map((i) => i.key)].map((w) => `- ${displayTarget(w).replace(/〜/g, "...")}`).join("\n");
  return `あなたは英語学習者のための物語を書く作家です。
学習者が指定したキーワードを元にした、短い英語の物語を書いてください。
学習者が、いまのレベルより1つ上の単語を、物語の中で自然に覚えられるようにするためのものです。

# キーワード（物語の設定・あらすじの要素）
${keywords}

# 条件
- 長さ: ${len.label}
- 下の「候補の語句」から、キーワードの物語に合うものを ${picks} 個ほど選び、物語の中で自然に使う（活用形は自由。大事な語は2回以上使ってもよい）
- 候補には、人名・地名・会社名・商品名などの固有名詞や、略語・口語の短い語（ahh など）が混ざっていることがあるが、それは選ばない
- 候補の語句以外は、学習者のいまのレベル「${levelLabel}」で無理なく読める単語だけにする（候補の語句は「${nextLabel}」の範囲）
- 会話文を入れてもよい。読んで楽しい、筋のある物語にする

# 候補の語句
${list}

# 出力の形式
説明やあいさつは書かず、次の形式だけを、コードブロックの中に出力してください。
- 1行目に「タイトル:」で、物語の英語のタイトル
- その後、1文ずつ「[番号] 英文」の行。番号は 1 から順に付ける
- 各文の次の行に「訳:」で、自然な日本語訳
- その次の行に「語句:」で、その文で使った「候補の語句」を、
  「文の中の形 = 品詞「この文での意味」【訳の中で対応する部分】」の形で「 / 」で区切って並べる。
  【 】の中は、「訳:」の文から、その語句に当たる部分をそのまま抜き出す。使っていなければ「語句:」の行は省く

\`\`\`
タイトル: The Last Signal
[1] Maya had always been skeptical of the rumors about the old radio tower.
訳: マヤは、古い電波塔のうわさにずっと懐疑的だった。
語句: skeptical = 形容詞「懐疑的な」【懐疑的】
[2] But one night, she decided to bite the bullet and climb it.
訳: しかしある夜、彼女は覚悟を決めて、それに登ることにした。
語句: bite the bullet = イディオム「覚悟してやる」【覚悟を決めて】
\`\`\``;
}

// 答えの「タイトル:」の行を取り出す
export function parseStoryTitle(text) {
  const m = String(text ?? "").match(/^\s*(?:タイトル|Title)\s*[:：]\s*(.+?)\s*$/im);
  return m ? m[1].replace(/^["'「]|["'」]$/g, "").trim().slice(0, 80) : "";
}
