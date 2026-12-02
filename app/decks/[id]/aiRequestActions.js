"use server";

import { revalidatePath } from "next/cache";
import { ownsDeck, requireUser } from "@/lib/auth";
import { cancelCardExplanations, getCardAiStatus, requestCardExplanations } from "@/lib/cardAiRequests";

// 「AI に頼む」（試作）。自分の単語帳だけ
async function owned(deckIdArg) {
  const user = await requireUser();
  const deckId = Number(deckIdArg);
  const ok = Number.isSafeInteger(deckId) && deckId > 0 && (await ownsDeck(user.id, deckId));
  return ok ? { user, deckId } : null;
}
const NOT_FOUND = { error: "単語帳が見つかりません" };

export async function askAi(deckIdArg) {
  const o = await owned(deckIdArg);
  if (!o) return NOT_FOUND;
  const r = await requestCardExplanations(o.user.id, o.deckId);
  revalidatePath(`/decks/${o.deckId}`);
  return r;
}

export async function cancelAi(deckIdArg) {
  const o = await owned(deckIdArg);
  if (!o) return NOT_FOUND;
  const r = await cancelCardExplanations(o.user.id, o.deckId);
  revalidatePath(`/decks/${o.deckId}`);
  return r;
}

// 待っている間、画面が少しずつ確かめる（読むだけ）
export async function aiStatus(deckIdArg) {
  const o = await owned(deckIdArg);
  if (!o) return NOT_FOUND;
  return { error: null, ...(await getCardAiStatus(o.user.id, o.deckId)) };
}
