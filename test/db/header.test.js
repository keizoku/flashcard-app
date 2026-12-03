import { existsSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";
import RootLayout, { metadata } from "@/app/layout";
import SettingsPage from "@/app/settings/page";
import { pool } from "@/lib/db";
import { setDisplayName } from "@/lib/sharing";
import { createUser, loginAs, resetDb } from "../helpers.js";

// 画面の上のヘッダー。レベル・アカウントなどは「設定」の1つにまとめ、ログインの ID も表示名も出さない

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return textOf(node.props?.children);
}

// リンク先（href）を全部集める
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

// href が /settings のリンク
function settingsLink(node) {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = settingsLink(n);
      if (found) return found;
    }
    return null;
  }
  if (node.props?.href === "/settings") return node;
  return settingsLink(node.props?.children);
}

let me;
beforeEach(async () => {
  await resetDb();
  me = await createUser({ username: "me" });
  await loginAs(me);
});

describe("ヘッダーの設定のリンク", () => {
  test("SS-10 「設定」のリンクが1つだけ（レベル設定・アカウントは別に出さない）。表示名があってもなくても、表示名もログインの ID も出さない", async () => {
    let page = await RootLayout({ children: null });
    expect(textOf(settingsLink(page))).toBe("設定");
    expect(hrefsOf(page).filter((h) => h === "/settings")).toHaveLength(1);
    expect(hrefsOf(page)).not.toContain("/account");
    expect(textOf(page)).not.toMatch(/レベル設定|アカウント|\bme\b/);

    await setDisplayName(me.id, "たろう");
    page = await RootLayout({ children: null });
    expect(textOf(settingsLink(page))).toBe("設定");
    expect(textOf(page)).not.toMatch(/たろう|\bme\b/);
  });
});

describe("ほかの人の単語帳を使う入り口", () => {
  test("SS-11 「動画を探す」はない。ほかの人の単語帳は、本人が公開したものだけを「みんなの単語帳」で使う", async () => {
    const page = await RootLayout({ children: null });
    expect(textOf(page)).not.toContain("動画を探す");
    expect(hrefsOf(page)).not.toContain("/search");
    expect(hrefsOf(page)).toContain("/shared");
    // 公開していない単語帳の動画を集める画面と道具は、もうない
    expect(existsSync("app/search")).toBe(false);
    expect(existsSync("lib/recommend.js")).toBe(false);
  });
});

describe("アプリの名前", () => {
  test("SS-14 ヘッダーの左に「イマージョン・フラッシュカード」（トップへのリンク）。画面の題名は「〇〇 | イマージョン・フラッシュカード」", async () => {
    const page = await RootLayout({ children: null });
    const brand = (function find(node) {
      if (node == null || typeof node !== "object") return null;
      if (Array.isArray(node)) return node.map(find).find(Boolean) ?? null;
      if (node.props?.className === "brand") return node;
      return find(node.props?.children);
    })(page);
    expect(brand.props.href).toBe("/");
    expect(textOf(brand)).toBe("イマージョン・フラッシュカード");
    expect(metadata.title).toEqual({ default: "イマージョン・フラッシュカード", template: "%s | イマージョン・フラッシュカード" });
    // 前の名前だけ（「イマージョン・」なし）は、どこにも出さない
    expect(textOf(page).replaceAll("イマージョン・フラッシュカード", "")).not.toContain("フラッシュカード");
  });
});

// 設定の画面: タブで切り替え、選んだタブの中身だけを出す
describe("設定の画面のタブ", () => {
  const open = (tab) => SettingsPage({ searchParams: Promise.resolve(tab ? { tab } : {}) });
  // 選んでいるタブ（aria-current="page"）の文字
  const current = (node) => {
    if (node == null || typeof node !== "object") return null;
    if (Array.isArray(node)) return node.map(current).find(Boolean) ?? null;
    if (node.props?.["aria-current"] === "page") return textOf(node);
    return current(node.props?.children);
  };

  test("SS-12 タブの URL（学習 /settings・アカウント ?tab=account・AI ?tab=ai）。選んだタブの中身だけを出す。知らないタブは学習", async () => {
    let page = await open();
    expect(hrefsOf(page)).toEqual(expect.arrayContaining(["/settings", "/settings?tab=account", "/settings?tab=ai"]));
    expect(current(page)).toBe("学習");
    expect(textOf(page)).toContain("「知ってる」にした単語");
    expect(textOf(page)).not.toContain("ログイン中の ID");

    page = await open("account");
    expect(current(page)).toBe("アカウント");
    expect(textOf(page)).toContain("ログイン中の ID");
    expect(textOf(page)).not.toContain("「知ってる」にした単語");
    expect(textOf(page)).not.toContain("API の鍵");

    page = await open("ai");
    expect(current(page)).toBe("AI とつなぐ");
    expect(textOf(page)).toContain("API の鍵");
    expect(textOf(page)).not.toContain("ログイン中の ID");

    expect(current(await open("nope"))).toBe("学習");
  });

  test("SS-13 おためし中は「AI とつなぐ」のタブがない。?tab=ai を開いても学習を出す", async () => {
    await pool.query("UPDATE users SET guest_expires_at = now() + interval '1 day' WHERE id = $1", [me.id]);
    let page = await open("ai");
    expect(hrefsOf(page)).not.toContain("/settings?tab=ai");
    expect(current(page)).toBe("学習");
    page = await open("account");
    expect(current(page)).toBe("おためし");
    expect(textOf(page)).toContain("おためしを終える");
  });
});
