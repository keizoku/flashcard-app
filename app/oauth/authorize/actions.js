"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AUTHORIZE_PARAMS, callbackUrl, checkAuthorizeRequest, createAuthorizationCode } from "@/lib/oauth";
import { needsTermsAgreement } from "@/lib/terms";

// 許可の画面のボタン。画面から送られた値は信じず、もう一度すべて確かめる。
// （ほかのサイトから送られた操作は、Next.js が Origin を見て断る）
export async function decideConnection(formData) {
  const params = {};
  for (const k of AUTHORIZE_PARAMS) {
    const values = formData.getAll(k).map(String);
    if (values.length) params[k] = values.length === 1 ? values[0] : values;
  }
  const here = `/oauth/authorize?${new URLSearchParams(
    Object.entries(params).flatMap(([k, v]) => [v].flat().map((x) => [k, x]))
  )}`;

  const user = await getCurrentUser();
  // ログインが切れた・画面を出したあとで別の人に変わった・規約に同意していないときは、許可せずに画面を出し直す
  if (!user || String(user.id) !== formData.get("user") || needsTermsAgreement(user) || user.guestExpiresAt) redirect(here);

  const checked = await checkAuthorizeRequest(params);
  if (checked.error) redirect(here);
  if (checked.redirectTo) redirect(checked.redirectTo);
  if (formData.get("decision") !== "allow") {
    redirect(callbackUrl(checked.request, { error: "access_denied" }));
  }
  const code = await createAuthorizationCode(user, checked.request);
  redirect(callbackUrl(checked.request, { code }));
}
