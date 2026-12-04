// 記憶テストの出し方（学習の画面で切り替える。端末ごとにブラウザに保存する）
//   normal … 例文を見て、覚えたい語の意味を思い出す
//   cloze  … 例文の覚えたい語を空欄にして、和訳を手がかりに語を思い出す
//   listen … 例文を見ずに、動画のその場面の音（動画がなければ読み上げ）を聞いて、意味を思い出す
export const STUDY_MODES = [
  { key: "normal", label: "ふつう" },
  { key: "cloze", label: "穴埋め" },
  { key: "listen", label: "聞き取り" },
];

// 文の中の語（forms）を空欄にした部品 → [{ text }, { blank: "語" }, ...]。重なる語は前のものだけ
export function clozeParts(text, spans) {
  const parts = [];
  let pos = 0;
  for (const s of spans) {
    if (s.from < pos) continue;
    if (s.from > pos) parts.push({ text: text.slice(pos, s.from) });
    parts.push({ blank: text.slice(s.from, s.to) });
    pos = s.to;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos) });
  return parts;
}

// 空欄に出す文字。語の長さのめやすが分かるように、1文字目だけ見せる（例: "c____"）
export function blankHint(word) {
  return word.length <= 1 ? "_" : `${word[0]}${"_".repeat(Math.min(word.length - 1, 12))}`;
}

// 動画の場面を何秒流すか。カードには文の始まりの時刻しかないので、語の数から決める（3〜15秒）
export function clipSeconds(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(15, Math.max(3, Math.round(words * 0.45 + 1.5)));
}
