"use server";

import { requireUser } from "@/lib/auth";
import { recordReviewFor, undoReviewFor } from "@/lib/reviewRecord";

// 学習中の画面を読み直さないよう、このファイルでは revalidatePath を呼ばない
// （デッキ画面・一覧・統計は毎回 DB から読み直すので、戻ったときに最新になる）

function toId(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// 「覚えている / 覚えていない」を記録して、次に出す日時を決める（中身は lib/reviewRecord.js）。
// 戻り値の logId を undoReview に渡すと、答える前の状態に戻せる
export async function recordReview(cardIdArg, remembered) {
  const user = await requireUser();
  const cardId = toId(cardIdArg);
  if (!cardId) return { error: "カードが見つかりません" };
  const r = await recordReviewFor(user.id, cardId, remembered);
  if (r.error) return { error: r.error };
  return { error: null, box: r.box, days: r.days, logId: r.logId };
}

// 直前の答えを取り消して、答える前の状態に戻す（そのカードの最新の記録だけ取り消せる）
export async function undoReview(logIdArg) {
  const user = await requireUser();
  const logId = toId(logIdArg);
  if (!logId) return { error: "取り消す記録が見つかりません" };
  return undoReviewFor(user.id, logId);
}
