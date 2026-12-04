// 復習の間隔を、カードごとの覚え具合から決める（FSRS 4.5 の計算。https://github.com/open-spaced-repetition/fsrs4anki）。
// このアプリの答えは「覚えている / 覚えていない」の2つなので、FSRS の Good（3）と Again（1）として計算する。
//   stability（安定度）… 思い出せる確率が 90% に下がるまでの日数。次に出すまでの日数になる
//   difficulty（難しさ）… 1〜10。「覚えていない」が続くと上がり、安定度が伸びにくくなる
// 値は答えるたびに必ず計算して残す（設定で「決まった間隔」にしていても）。あとで切り替えても、それまでの答えを使える

export const W = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246,
  1.587, 0.2272, 2.8755,
];
const DECAY = -0.5;
const FACTOR = 19 / 81;
export const MAX_INTERVAL_DAYS = 365;

const clampD = (d) => Math.min(10, Math.max(1, d));
const initDifficulty = (g) => clampD(W[4] - (g - 3) * W[5]);

// t 日たったときに思い出せる確率
export function retrievability(elapsedDays, stability) {
  return Math.pow(1 + (FACTOR * Math.max(elapsedDays, 0)) / stability, DECAY);
}

// 答える前の状態から、答えたあとの状態を出す。
//   prev: { stability, difficulty }（まだ答えていなければ null）、elapsedDays: 前に答えてからの日数
//   → { stability, difficulty, days }（days: 次に出すまでの日数。覚えていないときは 0）
export function nextFsrs(prev, remembered, elapsedDays) {
  const g = remembered ? 3 : 1;
  let stability;
  let difficulty;
  if (!prev || !prev.stability) {
    stability = W[g - 1];
    difficulty = initDifficulty(g);
  } else {
    const { stability: s, difficulty: d } = prev;
    const r = retrievability(elapsedDays, s);
    difficulty = clampD(W[7] * initDifficulty(3) + (1 - W[7]) * (d - W[6] * (g - 3)));
    if (remembered) {
      stability = s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) + 1);
    } else {
      stability = Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
    }
  }
  stability = Math.max(stability, 0.1);
  const days = remembered ? Math.min(MAX_INTERVAL_DAYS, Math.max(1, Math.round(stability))) : 0;
  return { stability, difficulty, days };
}

// FSRS の値がまだないカード（この機能より前に学習したカード）は、今の段階の間隔から始める
export function stateFromBox(intervalDays) {
  return { stability: Math.max(intervalDays, 0.5), difficulty: W[4] };
}
