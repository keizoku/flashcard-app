import "server-only";
import { pool } from "./db.js";
import { LEARNED_BOX } from "./review.js";
import { attachTargets } from "./targets.js";

// 苦手なカード: 「覚えていない」を押したことがあるカード。単語帳をまたいで集める。
// まだ覚えていない（段階が低い）もの → 「覚えていない」の回数が多いもの、の順
export const WEAK_LIMIT = 20;

export async function getWeakCards(userId, limit = WEAK_LIMIT) {
  const { rows } = await pool.query(
    `SELECT c.id, c.deck_id, c.front, c.back, c.target_word, c.target_form, c.video_id, c.start_seconds,
            c.ai_translation, c.ai_translation_form, c.ai_meaning, c.ai_examples, c.ai_trivia
     FROM cards c JOIN decks d ON d.id = c.deck_id
     WHERE d.user_id = $1 AND c.lapse_count > 0
     ORDER BY (c.review_box >= ${LEARNED_BOX}), c.lapse_count DESC, c.review_box, c.id
     LIMIT $2`,
    [userId, limit]
  );
  return attachTargets(rows);
}
