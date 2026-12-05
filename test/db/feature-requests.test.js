import { afterEach, beforeEach, describe, expect, test } from "vitest";
import AdminRequestsPage from "@/app/admin/requests/page";
import AdminPage from "@/app/admin/page";
import { GET as cleanupRoute } from "@/app/api/cron/cleanup-guests/route";
import Landing from "@/app/landing/Landing";
import RootLayout from "@/app/layout";
import RequestsPage from "@/app/requests/page";
import { submitFeatureRequest } from "@/app/requests/actions";
import { pool } from "@/lib/db";
import {
  getRequestSummary,
  listFeatureRequests,
  MAX_REQUEST_TEXT,
  MAX_REQUESTS_PER_IP,
  parseRequestForm,
} from "@/lib/featureRequests";
import { createUser, loginAs, logoutCookie, resetDb, runAction } from "../helpers.js";

// 機能の要望（/requests）。ログインしていなくても、分類された形で出せる。返事はしない（吸い上げのための仕組み）。
// 管理者だけが /admin/requests で読む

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

const isNotFound = (promise) =>
  promise.then(
    () => false,
    (err) => {
      if (err.notFound) return true;
      throw err;
    }
  );

function form(fields = {}) {
  const base = { category: "study", kind: "new", importance: "2", situation: "記憶テストのとき、前のカードに戻れない", wish: "← で戻れるとうれしい" };
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...fields })) {
    if (Array.isArray(v)) v.forEach((x) => fd.append(k, x));
    else if (v != null) fd.append(k, v);
  }
  return fd;
}

const send = async (fields, ip = "203.0.113.50") => {
  globalThis.testHeaders = { "x-forwarded-for": ip };
  return submitFeatureRequest({ error: null, sent: 0 }, form(fields));
};

const rows = async () => (await pool.query("SELECT * FROM feature_requests ORDER BY id")).rows;

beforeEach(async () => {
  await resetDb();
});
afterEach(() => {
  delete process.env.ADMIN_USERNAMES;
});

describe("要望の書き方", () => {
  test("FR-01 分類・種類・大事さは決まった中から選ぶ。2つの文はどちらも必要で、300文字まで。改行と空白はまとめる。端末は決まったものだけを1回ずつ", () => {
    const ok = parseRequestForm(form({ situation: "  前の\n\nカードに  戻れない ", devices: ["pc", "phone", "pc", "tv"] }));
    expect(ok.value).toEqual({
      category: "study",
      kind: "new",
      importance: 2,
      situation: "前の カードに 戻れない",
      wish: "← で戻れるとうれしい",
      devices: ["pc", "phone"],
    });
    expect(parseRequestForm(form({ category: "nope" })).error).toContain("何についての要望か");
    expect(parseRequestForm(form({ category: null })).error).toContain("何についての要望か");
    expect(parseRequestForm(form({ kind: "x" })).error).toContain("どんな要望か");
    expect(parseRequestForm(form({ importance: "4" })).error).toContain("どのくらい大事か");
    expect(parseRequestForm(form({ situation: "   " })).error).toContain("どんなときに困るか");
    expect(parseRequestForm(form({ wish: "" })).error).toContain("どうなるとうれしいか");
    expect(parseRequestForm(form({ wish: "あ".repeat(MAX_REQUEST_TEXT + 1) })).error).toContain(`${MAX_REQUEST_TEXT} 文字まで`);
    expect(parseRequestForm(form({ wish: "あ".repeat(MAX_REQUEST_TEXT) })).value.wish).toHaveLength(MAX_REQUEST_TEXT);
  });
});

describe("要望を出す", () => {
  test("FR-02 ログインしていなくても出せる（だれかは残さない）。ログインしていれば、その人の ID を残す。まちがいがあれば保存しない", async () => {
    expect(await send({ devices: ["tablet"] })).toEqual({ error: null, sent: 1 });
    const u = await createUser({ username: "hanako" });
    await loginAs(u);
    expect(await send({ category: "video" })).toEqual({ error: null, sent: 1 });
    expect((await send({ kind: "x" })).error).toContain("どんな要望か");

    const r = await rows();
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ user_id: null, category: "study", kind: "new", importance: 2, devices: ["tablet"] });
    expect(r[0].ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r[0].ip_hash).not.toContain("203.0.113.50");
    expect(r[1]).toMatchObject({ user_id: u.id, category: "video" });
  });

  test("FR-03 同じ接続元からは1日5件まで。ほかの接続元からは出せる", async () => {
    for (let i = 0; i < MAX_REQUESTS_PER_IP; i++) expect((await send({}, "198.51.100.1")).error).toBeNull();
    expect((await send({}, "198.51.100.1")).error).toContain(`1日に${MAX_REQUESTS_PER_IP}件まで`);
    expect((await send({}, "198.51.100.2")).error).toBeNull();
    expect(await rows()).toHaveLength(MAX_REQUESTS_PER_IP + 1);
  });

  test("FR-04 1日1回の片付けで、1日たった要望の接続元のハッシュを消す（要望は残す）。新しいものは消さない", async () => {
    await send({}, "198.51.100.3");
    await send({}, "198.51.100.4");
    const [old] = await rows();
    await pool.query("UPDATE feature_requests SET created_at = now() - interval '25 hours' WHERE id = $1", [old.id]);
    const res = await cleanupRoute();
    expect(await res.json()).toMatchObject({ deleted: 0, forgotten: 1, disconnected: 0 });
    const r = await rows();
    expect(r).toHaveLength(2);
    expect(r[0].ip_hash).toBeNull();
    expect(r[1].ip_hash).not.toBeNull();
  });

  test("FR-05 出した人のアカウントが消えても、要望は残る（だれかは消える）", async () => {
    const u = await createUser({ username: "gone" });
    await loginAs(u);
    await send({});
    await pool.query("DELETE FROM users WHERE id = $1", [u.id]);
    const r = await rows();
    expect(r).toHaveLength(1);
    expect(r[0].user_id).toBeNull();
  });

  test("FR-06 要望の画面は、返事はしないことを伝えてからフォームを出す。トップ（ログインしていない人）と、画面の下に入口のリンクがある", async () => {
    const text = textOf(RequestsPage());
    expect(text).toContain("お返事はしません");
    expect(text).toContain("個人がわかることは書かないでください");
    expect(hrefsOf(Landing())).toContain("/requests");
    expect(hrefsOf(await RootLayout({ children: null }))).toContain("/requests");
  });
});

describe("管理者が要望を読む", () => {
  beforeEach(() => {
    process.env.ADMIN_USERNAMES = "admin";
  });

  test("FR-07 分類ごとの数・30日の数・種類ごとの数と、大事さの合計（重み）。重みの多い順", async () => {
    await send({ category: "study", kind: "new", importance: "1" });
    await send({ category: "study", kind: "bug", importance: "1" });
    await send({ category: "video", kind: "improve", importance: "3" }, "203.0.113.60");
    await pool.query("UPDATE feature_requests SET created_at = now() - interval '40 days' WHERE kind = 'bug'");

    const s = await getRequestSummary();
    expect(s.total).toBe(3);
    expect(s.byCategory.map((c) => c.category)).toEqual(["video", "study"]);
    expect(s.byCategory[1]).toMatchObject({ count: 2, weight: 2, recent: 1, kinds: { new: 1, improve: 0, confusing: 0, bug: 1 } });
  });

  test("FR-08 一覧は新しい順で、分類・種類で絞れる。出した人は ID だけ（ログインしていなければ出さない）", async () => {
    const u = await createUser({ username: "taro" });
    await send({ category: "study" });
    await loginAs(u);
    await send({ category: "video", kind: "confusing" });
    logoutCookie();

    const all = await listFeatureRequests();
    expect(all.map((r) => r.category)).toEqual(["video", "study"]);
    expect(all[0]).toMatchObject({ userId: u.id, username: "taro" });
    expect(all[1]).toMatchObject({ userId: null, username: null });
    expect((await listFeatureRequests({ category: "study" })).map((r) => r.category)).toEqual(["study"]);
    expect(await listFeatureRequests({ category: "video", kind: "new" })).toEqual([]);
  });

  test("FR-09 要望を読む画面（/admin/requests）は管理者だけ。ほかの人は「見つかりません」、ログインしていなければログイン画面へ。管理の画面に入口がある", async () => {
    await send({ wish: "ひみつの要望" });
    await expect(runAction(AdminRequestsPage({ searchParams: Promise.resolve({}) }))).resolves.toEqual({ result: null, redirectTo: "/login" });
    const other = await createUser({ username: "other" });
    await loginAs(other);
    expect(await isNotFound(AdminRequestsPage({ searchParams: Promise.resolve({}) }))).toBe(true);
    logoutCookie();

    const admin = await createUser({ username: "admin" });
    await loginAs(admin);
    const text = textOf(await AdminRequestsPage({ searchParams: Promise.resolve({ category: "study", kind: "bogus" }) }));
    expect(text).toContain("機能の要望（1件）");
    expect(text).toContain("ひみつの要望");
    expect(text).toContain("記憶テスト（覚える）");
    expect(hrefsOf(await AdminPage())).toContain("/admin/requests");
  });
});
