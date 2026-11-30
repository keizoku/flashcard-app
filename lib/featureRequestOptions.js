// 機能の要望で選ぶものの一覧と、フォームの値の確かめ方。画面（ブラウザ）とサーバーの両方で使う
// 何についての要望か（画面の選びやすい順）
export const REQUEST_CATEGORIES = [
  { value: "make", label: "字幕からカードを作る" },
  { value: "study", label: "記憶テスト（覚える）" },
  { value: "video", label: "動画・リスニング" },
  { value: "speech", label: "読み上げ・発音" },
  { value: "translate", label: "和訳・解説（AI）" },
  { value: "story", label: "物語" },
  { value: "stats", label: "統計・勉強時間" },
  { value: "shared", label: "みんなの単語帳" },
  { value: "mobile", label: "スマートフォン・タブレット" },
  { value: "account", label: "登録・ログイン・アカウント" },
  { value: "other", label: "その他" },
];

// どんな要望か
export const REQUEST_KINDS = [
  { value: "new", label: "新しい機能がほしい" },
  { value: "improve", label: "今の機能を、もっとこうしてほしい" },
  { value: "confusing", label: "使い方がわかりにくい" },
  { value: "bug", label: "うまく動かない（不具合かも）" },
];

// どのくらい大事か
export const REQUEST_IMPORTANCE = [
  { value: 1, label: "あるとうれしい" },
  { value: 2, label: "ないと不便" },
  { value: 3, label: "これがないと、使い続けにくい" },
];

export const REQUEST_DEVICES = [
  { value: "pc", label: "パソコン" },
  { value: "phone", label: "スマートフォン" },
  { value: "tablet", label: "タブレット" },
];

export const MAX_REQUEST_TEXT = 300;

const labelOf = (list, value) => list.find((x) => x.value === value)?.label ?? String(value);
export const categoryLabel = (v) => labelOf(REQUEST_CATEGORIES, v);
export const kindLabel = (v) => labelOf(REQUEST_KINDS, v);
export const importanceLabel = (v) => labelOf(REQUEST_IMPORTANCE, Number(v));
export const deviceLabel = (v) => labelOf(REQUEST_DEVICES, v);

// 改行・前後の空白をまとめる。長すぎる・空なら null
function cleanText(raw) {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s || s.length > MAX_REQUEST_TEXT) return null;
  return s;
}

// フォームの値を確かめる → { value } か { error }
export function parseRequestForm(formData) {
  const category = String(formData.get("category") ?? "");
  const kind = String(formData.get("kind") ?? "");
  const importance = Number(formData.get("importance"));
  if (!REQUEST_CATEGORIES.some((c) => c.value === category)) return { error: "何についての要望かを選んでください" };
  if (!REQUEST_KINDS.some((k) => k.value === kind)) return { error: "どんな要望かを選んでください" };
  if (!REQUEST_IMPORTANCE.some((i) => i.value === importance)) return { error: "どのくらい大事かを選んでください" };
  const rawSituation = String(formData.get("situation") ?? "").trim();
  const rawWish = String(formData.get("wish") ?? "").trim();
  if (!rawSituation) return { error: "「どんなときに困るか」を書いてください" };
  if (!rawWish) return { error: "「どうなるとうれしいか」を書いてください" };
  const situation = cleanText(rawSituation);
  const wish = cleanText(rawWish);
  if (!situation || !wish) return { error: `文は、それぞれ ${MAX_REQUEST_TEXT} 文字までにしてください` };
  const devices = [...new Set(formData.getAll("devices").map(String))].filter((d) =>
    REQUEST_DEVICES.some((x) => x.value === d)
  );
  return { value: { category, kind, importance, situation, wish, devices } };
}

