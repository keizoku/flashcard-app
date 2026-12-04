"use client";

import { useSyncExternalStore } from "react";
import { STUDY_MODES } from "@/lib/studyModes";

// 記憶テストの出し方を、このブラウザに覚えておく（localStorage）
const KEY = "flashcard-study-mode";
const listeners = new Set();

function read() {
  try {
    const v = localStorage.getItem(KEY);
    return STUDY_MODES.some((m) => m.key === v) ? v : "normal";
  } catch {
    return "normal";
  }
}

export function setStudyMode(mode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // 保存できない環境では、この画面の間だけ
  }
  listeners.forEach((l) => l());
}

export function useStudyMode() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => "normal"
  );
}
