"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createApiKey, deleteApiKey } from "@/lib/apiKeys";
import { deleteConnection } from "@/lib/oauth";
import { setDisplayName } from "@/lib/sharing";

// 表示名を変える（公開したデッキに、作った人として出る）
export async function updateDisplayName(prevState, formData) {
  const user = await requireUser();
  const result = await setDisplayName(user.id, formData.get("displayName"));
  if (result.error) return { error: result.error, saved: false };
  revalidatePath("/shared");
  return { error: null, saved: true, name: result.name };
}

// ---- API の鍵（AI のアプリとつなぐ） ----------------------------------------
// 作るときは、AI のアプリ（運営は別の会社）に単語帳の内容が渡り、そのアプリから記憶テストの結果を記録できることを確かめてもらう。鍵は一度だけ返す
export async function createApiKeyAction(prevState, formData) {
  const user = await requireUser();
  if (formData.get("understand") !== "on") {
    return { error: "AI のアプリに単語帳・カードの内容が渡り、クイズの結果を記録できることを確かめて、チェックを入れてください", key: null };
  }
  const r = await createApiKey(user, formData.get("name"));
  if (r.error) return { error: r.error, key: null };
  revalidatePath("/settings");
  return { error: null, key: r.key };
}

// 鍵を消す（自分のものだけ）。消した鍵では、すぐに読めなくなる
export async function deleteApiKeyAction(keyId) {
  const user = await requireUser();
  const id = Number(keyId);
  if (!Number.isSafeInteger(id)) return { error: "見つかりません" };
  const r = await deleteApiKey(user.id, id);
  if (!r.deleted) return { error: "見つかりません" };
  revalidatePath("/settings");
  return { error: null };
}

// AI のアプリとの接続（OAuth）を解除する（自分のものだけ）。トークンは、すぐに使えなくなる
export async function deleteConnectionAction(connectionId) {
  const user = await requireUser();
  const id = Number(connectionId);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) return { error: "見つかりません" };
  if (!(await deleteConnection(user.id, id)).deleted) return { error: "見つかりません" };
  revalidatePath("/settings");
  return { error: null };
}
