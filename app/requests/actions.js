"use server";

import { headers } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { parseRequestForm, saveFeatureRequest } from "@/lib/featureRequests";

// 機能の要望を出す。sent: この画面で送った数（送れたら1増やす。画面はお礼を出す）。
//ログインしていなくても出せる（ログインしていれば、だれが出したかも残す）
export async function submitFeatureRequest(prevState, formData) {
  const parsed = parseRequestForm(formData);
  const sent = Number(prevState?.sent ?? 0);
  if (parsed.error) return { error: parsed.error, sent };
  const user = await getCurrentUser();
  const r = await saveFeatureRequest(parsed.value, { user, headers: await headers() });
  if (r.error) return { error: r.error, sent };
  return { error: null, sent: sent + 1 };
}
