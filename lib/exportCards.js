import "server-only";
import { pool } from "./db.js";
import { STATUS_SQL, STATUSES } from "./review.js";
import { getTargetsByCard } from "./targets.js";
import { videoUrl } from "./youtube.js";

// 自分のカードを、ファイルに書き出す（設定の画面から）。やめても、学習したものを持ち出せるように。
//   csv  … 表計算ソフトで開ける CSV（UTF-8、BOM 付き）。学習の状態も入れる
//   anki … Anki に取り込めるタブ区切りのテキスト（表: 例文、裏: 和訳と語の意味。単語帳の名前をタグにする）

export async function exportRows(userId) {
  const { rows } = await pool.query(
    `SELECT c.id, d.name AS deck_name, c.front, c.back, c.ai_translation, c.ai_examples, c.ai_trivia,
            c.video_id, c.start_seconds, c.review_box, c.review_count, c.lapse_count,
            c.review_due_at, c.last_reviewed_at, c.created_at, ${STATUS_SQL} AS status
     FROM cards c JOIN decks d ON d.id = c.deck_id
     WHERE d.user_id = $1
     ORDER BY d.id, c.id`,
    [userId]
  );
  const targets = await getTargetsByCard(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, targets: targets.get(r.id) ?? [] }));
}

const iso = (d) => (d ? new Date(d).toISOString() : "");
const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label ?? key;

// CSV の1つの値。カンマ・引用符・改行を含むときは "" で囲む。
// 表計算ソフトで式として動かないよう、= + - @ で始まる値の前に ' を付ける
export function csvCell(value) {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export const CSV_HEADER = [
  "単語帳", "例文", "和訳", "覚えたい語", "語の意味", "裏のメモ", "ほかの例文", "豆知識", "動画",
  "覚え具合", "段階", "学習した回数", "覚えていない回数", "次に出す日時", "最後に学習した日時", "作った日時",
];

export function toCsv(rows) {
  const lines = [CSV_HEADER, ...rows.map((r) => [
    r.deck_name,
    r.front,
    r.ai_translation,
    r.targets.map((t) => t.word).join(" / "),
    r.targets.map((t) => (t.meaning ? `${t.word}: ${t.meaning}` : "")).filter(Boolean).join(" / "),
    r.back,
    (r.ai_examples ?? []).map((e) => `${e.en} | ${e.ja}`).join("\n"),
    r.ai_trivia,
    r.video_id ? videoUrl(r.video_id, r.start_seconds) : "",
    statusLabel(r.status),
    r.review_box,
    r.review_count,
    r.lapse_count,
    iso(r.review_due_at),
    iso(r.last_reviewed_at),
    iso(r.created_at),
  ])];
  return "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const html = (s) => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
// Anki の1つの値。タブと改行は使えないので、改行は <br> に、タブは空白にする
const ankiField = (s) => s.replaceAll("\t", " ").replace(/\r?\n/g, "<br>");

// 例文の中の覚えたい語を太字にする
function boldTargets(front, targets) {
  let out = html(front);
  for (const t of targets) {
    if (!t.form) continue;
    const f = html(t.form);
    const i = out.indexOf(f);
    if (i >= 0) out = `${out.slice(0, i)}<b>${f}</b>${out.slice(i + f.length)}`;
  }
  return out;
}

export function toAnki(rows) {
  const head = ["#separator:tab", "#html:true", "#tags column:3"];
  const lines = rows.map((r) => {
    const back = [
      html(r.ai_translation ?? ""),
      ...r.targets.filter((t) => t.meaning).map((t) => `<b>${html(t.word)}</b>: ${html(t.meaning)}`),
      html(r.back ?? ""),
    ].filter(Boolean).join("<br>");
    const tag = r.deck_name.trim().replace(/\s+/g, "_");
    return [boldTargets(r.front, r.targets), back, tag].map(ankiField).join("\t");
  });
  return [...head, ...lines].join("\n") + "\n";
}
