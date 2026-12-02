import { existsSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";
import RootLayout from "@/app/layout";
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
