import "server-only";
import { pool } from "./db.js";
import { nextLevelBand } from "./keywordStory.js";
import { LEARNED_BOX, TIME_ZONE } from "./review.js";
import { getWordState } from "./settings.js";
import { lemmasInRank } from "./vocab.js";

// 覚えた語の数の伸び（統計の画面）

// 月ごとに「覚えた」になったカードの数（直近 months か月、古い順）と、その月までの合計。
// 「覚えている」を押して段階が LEARNED_BOX に上がった記録を数える（あとで忘れても、その月に覚えた数には残す）
export async function learnedByMonth(userId, months = 12) {
  const { rows } = await pool.query(
    `WITH m AS (
       SELECT generate_series(date_trunc('month', now() AT TIME ZONE '${TIME_ZONE}') - make_interval(months => $2::int - 1),
                              date_trunc('month', now() AT TIME ZONE '${TIME_ZONE}'), '1 month') AS month
     ),
     ev AS (
       SELECT date_trunc('month', l.reviewed_at AT TIME ZONE '${TIME_ZONE}') AS month
       FROM review_logs l JOIN decks d ON d.id = l.deck_id
       WHERE d.user_id = $1 AND l.remembered AND l.prev_box = ${LEARNED_BOX - 1}
     )
     SELECT to_char(m.month, 'YYYY-MM') AS month,
            (SELECT COUNT(*) FROM ev WHERE ev.month = m.month)::int AS learned,
            (SELECT COUNT(*) FROM ev WHERE ev.month <= m.month)::int AS total
     FROM m ORDER BY m.month`,
    [userId, months]
  );
  return rows;
}

// 1つ上のレベルの段の語のうち、知っている語（「知ってる」・覚えた語）の数 → { label, known, size }
export async function nextBandProgress(userId, settings) {
  const band = nextLevelBand(settings);
  const words = lemmasInRank(band.from, band.to);
  const { knownWords } = await getWordState(userId);
  return { label: band.label, known: words.filter((w) => knownWords.has(w)).length, size: words.length };
}
