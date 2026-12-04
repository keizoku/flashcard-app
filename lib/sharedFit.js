import "server-only";
import { analyzeWithState, loadContext } from "./comprehension.js";
import { pool } from "./db.js";

// みんなの単語帳を、見ている人のレベルに合う順に並べる。
// 字幕のある単語帳は、見ている人の設定と学習の状態で字幕を解析し、
//   understood … わかる文（知らない語がない文）の割合
//   oneUnknown … 知らない語がちょうど1つの文（i+1。覚えるのにちょうどいい文）の割合
// を出す。oneUnknown が多い順に並べ、字幕のない単語帳（物語など）は、そのあとに新しい順で並べる

export async function addLevelFit(decks, viewerId) {
  const ids = decks.map((d) => d.id);
  if (ids.length === 0) return [];
  const { rows } = await pool.query(
    "SELECT id, transcript FROM decks WHERE id = ANY($1::int[]) AND published_at IS NOT NULL AND transcript IS NOT NULL AND kind = 'video'",
    [ids]
  );
  const ctx = await loadContext(viewerId);
  const fit = new Map();
  for (const d of rows) {
    const { comprehension: c } = await analyzeWithState(d.id, d.transcript, ctx);
    if (c.total > 0) {
      fit.set(d.id, {
        understood: Math.round((c.understood / c.total) * 100),
        oneUnknown: Math.round((c.byUnknown[1] / c.total) * 100),
      });
    }
  }
  return decks.map((d) => ({ ...d, fit: fit.get(d.id) ?? null }));
}

// レベルに合う順。同じなら、もとの順（新しい順）
export function sortByFit(decks) {
  return decks
    .map((d, i) => ({ d, i }))
    .sort((a, b) => (b.d.fit?.oneUnknown ?? -1) - (a.d.fit?.oneUnknown ?? -1) || a.i - b.i)
    .map((x) => x.d);
}
