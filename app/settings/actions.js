"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { NEW_PER_DAY_CHOICES } from "@/lib/due";
import { deleteSubscription, saveSubscription } from "@/lib/push";
import { findLevel, MAX_VOCAB_SIZE, MIN_VOCAB_SIZE } from "@/lib/levels";

export async function saveSettings(prevState, formData) {
  const user = await requireUser();
  const level = findLevel(String(formData.get("level") ?? ""));
  if (!level) return { error: "レベルを選んでください", saved: false };

  let vocabSize = level.vocabSize;
  if (level.key === "custom") {
    vocabSize = Number(formData.get("vocabSize"));
    if (!Number.isInteger(vocabSize) || vocabSize < MIN_VOCAB_SIZE || vocabSize > MAX_VOCAB_SIZE) {
      return {
        error: `語彙数は ${MIN_VOCAB_SIZE.toLocaleString()}〜${MAX_VOCAB_SIZE.toLocaleString()} の整数で入力してください`,
        saved: false,
      };
    }
  }

  await pool.query(
    `INSERT INTO settings (user_id, level_key, vocab_size) VALUES ($3, $1, $2)
     ON CONFLICT (user_id) DO UPDATE SET level_key = EXCLUDED.level_key, vocab_size = EXCLUDED.vocab_size`,
    [level.key, vocabSize, user.id]
  );
  revalidatePath("/", "layout");
  return { error: null, saved: true };
}

// 「知ってる」に登録した単語を取り消す
export async function forgetKnownWord(word) {
  const user = await requireUser();
  const w = String(word ?? "");
  if (!w || w.length > 80) return { error: "単語が正しくありません" };
  await pool.query("DELETE FROM known_words WHERE word = $1 AND user_id = $2", [w, user.id]);
  revalidatePath("/settings");
  return { error: null };
}

// 1日に新しく出すカードの枚数を保存する（"none" は上限なし）
export async function saveNewPerDay(prevState, formData) {
  const user = await requireUser();
  const raw = String(formData.get("newPerDay") ?? "");
  const value = raw === "none" ? null : Number(raw);
  if (!NEW_PER_DAY_CHOICES.includes(value)) return { error: "枚数を選んでください", saved: false };
  await pool.query(
    `INSERT INTO settings (user_id, level_key, vocab_size, new_per_day) VALUES ($1, 'eiken-2', 5000, $2)
     ON CONFLICT (user_id) DO UPDATE SET new_per_day = EXCLUDED.new_per_day`,
    [user.id, value]
  );
  revalidatePath("/", "layout");
  return { error: null, saved: true };
}

// 復習の間隔の決め方を保存する（fixed / fsrs）
export async function saveScheduler(prevState, formData) {
  const user = await requireUser();
  const value = String(formData.get("scheduler") ?? "");
  if (value !== "fixed" && value !== "fsrs") return { error: "決め方を選んでください", saved: false };
  await pool.query(
    `INSERT INTO settings (user_id, level_key, vocab_size, scheduler) VALUES ($1, 'eiken-2', 5000, $2)
     ON CONFLICT (user_id) DO UPDATE SET scheduler = EXCLUDED.scheduler`,
    [user.id, value]
  );
  revalidatePath("/settings");
  return { error: null, saved: true };
}

// 毎日のお知らせの送り先（この端末）を保存する・消す
export async function subscribePush(subscription) {
  const user = await requireUser();
  return saveSubscription(user.id, subscription);
}

export async function unsubscribePush(endpoint) {
  const user = await requireUser();
  await deleteSubscription(user.id, endpoint);
  return { error: null };
}
