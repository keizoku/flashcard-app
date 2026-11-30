import { expect, test } from "vitest";
import Landing from "@/app/landing/Landing";
import ReleasesPage from "@/app/releases/page";
import { formatReleaseDate, RELEASE_NOTES } from "@/lib/releaseNotes";

// リリースノート（新しく使えるようになった機能のお知らせ）と、トップページの紹介

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return textOf(node.props?.children);
}

function hrefsOf(node, out = []) {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => hrefsOf(n, out));
    return out;
  }
  if (typeof node.props?.href === "string") out.push(node.props.href);
  hrefsOf(node.props?.children, out);
  return out;
}

test("LP-01 お知らせは、日付（YYYY-MM-DD）・見出し・1文のまとめ・くわしい説明（1つ以上）があり、新しい順に並ぶ。同じ日の同じ見出しはない", () => {
  expect(RELEASE_NOTES.length).toBeGreaterThanOrEqual(3);
  const keys = new Set();
  for (const r of RELEASE_NOTES) {
    expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(r.date))).toBe(false);
    expect(r.title.trim().length).toBeGreaterThan(0);
    expect(r.summary.trim().length).toBeGreaterThan(0);
    expect(r.details.length).toBeGreaterThan(0);
    const key = `${r.date}-${r.title}`;
    expect(keys.has(key)).toBe(false);
    keys.add(key);
  }
  const dates = RELEASE_NOTES.map((r) => r.date);
  expect([...dates].sort().reverse()).toEqual(dates);
  expect(formatReleaseDate("2026-11-05")).toBe("2026年11月5日");
});

// JSX の中から、ある種類のタグを探す
function findTag(node, tag) {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = findTag(n, tag);
      if (found) return found;
    }
    return null;
  }
  if (node.type === tag) return node;
  return findTag(node.props?.children, tag);
}

test("LP-02 トップページ（ログインしていない人）には、横の列（aside）に新しい3つのお知らせを短く出し、/releases へのリンクを出す", () => {
  const page = findTag(Landing(), "aside");
  expect(page).not.toBeNull();
  const text = textOf(page);
  for (const r of RELEASE_NOTES.slice(0, 3)) {
    expect(text).toContain(r.title);
    expect(text).toContain(r.summary);
    expect(text).not.toContain(r.details[0]);
  }
  if (RELEASE_NOTES[3]) expect(text).not.toContain(RELEASE_NOTES[3].title);
  expect(hrefsOf(page)).toContain("/releases");
});

test("LP-03 リリースノートの画面（/releases）には、全部のお知らせを、くわしい説明つきで出す", () => {
  const text = textOf(ReleasesPage());
  for (const r of RELEASE_NOTES) {
    expect(text).toContain(formatReleaseDate(r.date));
    expect(text).toContain(r.title);
    for (const d of r.details) expect(text).toContain(d);
  }
});

test("LP-04 トップページは、イマージョン学習のための単語帳として紹介する（見る → 拾う → 覚える → また見る）", () => {
  const text = textOf(Landing());
  expect(text).toContain("イマージョン学習のための単語帳");
  for (const step of ["見る", "拾う", "覚える", "また見る"]) expect(text).toContain(step);
});
