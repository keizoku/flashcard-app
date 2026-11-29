import { afterEach, beforeEach, describe, expect, test } from "vitest";
import DailyTable from "@/app/admin/DailyTable";
import AdminPage from "@/app/admin/page";
import UserList from "@/app/admin/UserList";
import AdminUserPage from "@/app/admin/users/[id]/page";
import RootLayout from "@/app/layout";
import { endGuest, startGuest } from "@/app/try/actions";
import { isAdmin } from "@/lib/admin";
import { getAdminDaily, getAdminSummary } from "@/lib/adminStats";
import { getAdminUser, listAdminUsers } from "@/lib/adminUsers";
import { getCurrentUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { createCard, createDeck, createUser, formData, loginAs, logoutCookie, resetDb, runAction } from "../helpers.js";

// 管理者の画面（/admin）。ユーザーの数と、どのくらい使われているかを、全体の数と日ごとの推移で見る。
// 管理者は環境変数 ADMIN_USERNAMES（ログインの ID、カンマ区切り）で決める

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

// JSX の中から、ある部品に渡した props を探す
function propsOf(node, component) {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = propsOf(n, component);
      if (found) return found;
    }
    return null;
  }
  if (node.type === component) return node.props;
  return propsOf(node.props?.children, component);
}

const isNotFound = (promise) =>
  promise.then(
    () => false,
    (err) => {
      if (err.notFound) return true;
      throw err;
    }
  );

// 日本時間の「今日から n 日前」の日付（YYYY-MM-DD）
async function jstDay(daysAgo) {
  const { rows } = await pool.query(
    "SELECT to_char((now() AT TIME ZONE 'Asia/Tokyo')::date - $1::int, 'YYYY-MM-DD') AS d",
    [daysAgo]
  );
  return rows[0].d;
}

// n 日前の、日本時間の正午（日の変わり目にかからないように）
const ago = (days) =>
  `(((now() AT TIME ZONE 'Asia/Tokyo')::date - ${Number(days)}) + time '12:00') AT TIME ZONE 'Asia/Tokyo'`;

async function review(deckId, cardId, daysAgo) {
  await pool.query(`INSERT INTO review_logs (card_id, deck_id, remembered, reviewed_at) VALUES ($1, $2, true, ${ago(daysAgo)})`, [
    cardId,
    deckId,
  ]);
}

async function study(userId, seconds, daysAgo) {
  await pool.query(
    `INSERT INTO study_time (user_id, kind, source, seconds, recorded_at) VALUES ($1, 'vocab', 'auto', $2, ${ago(daysAgo)})`,
    [userId, seconds]
  );
}

const setCreated = (userId, daysAgo) => pool.query(`UPDATE users SET created_at = ${ago(daysAgo)} WHERE id = $1`, [userId]);

async function makeGuest(ip = "203.0.113.9") {
  globalThis.testHeaders = { "x-forwarded-for": ip };
  const { redirectTo } = await runAction(startGuest({ error: null }, formData({ agree: "on", terms: "on" })));
  expect(redirectTo).toBe("/");
  return getCurrentUser();
}

let admin;
let other;
beforeEach(async () => {
  await resetDb();
  process.env.ADMIN_USERNAMES = "Admin, boss";
  admin = await createUser({ username: "admin" });
  other = await createUser({ username: "other" });
});
afterEach(() => {
  delete process.env.ADMIN_USERNAMES;
});

describe("管理者かどうか", () => {
  test("AD-01 ADMIN_USERNAMES にある ID の人だけが管理者（大文字・小文字は同じとみなす）。空なら、だれも管理者でない。おためしユーザーは管理者にしない", () => {
    expect(isAdmin({ username: "admin", guestExpiresAt: null })).toBe(true);
    expect(isAdmin({ username: "BOSS", guestExpiresAt: null })).toBe(true);
    expect(isAdmin({ username: "other", guestExpiresAt: null })).toBe(false);
    expect(isAdmin({ username: "admin", guestExpiresAt: new Date() })).toBe(false);
    expect(isAdmin(null)).toBe(false);
    process.env.ADMIN_USERNAMES = "";
    expect(isAdmin({ username: "admin", guestExpiresAt: null })).toBe(false);
  });
});

describe("管理者の画面", () => {
  test("AD-02 管理者でない人が開くと「見つかりません」。ログインしていなければログイン画面へ", async () => {
    await expect(runAction(AdminPage())).resolves.toEqual({ result: null, redirectTo: "/login" });
    await loginAs(other);
    expect(await isNotFound(AdminPage())).toBe(true);
  });

  test("AD-03 管理者が開くと、全体の数・日ごとの推移・利用者の一覧を出す", async () => {
    await loginAs(admin);
    const page = await AdminPage();
    const text = textOf(page);
    expect(text).toContain("全体の数");
    expect(text).toContain("日ごとの推移");
    expect(text).toContain("利用者（2人）");
    expect(propsOf(page, UserList).users.map((u) => u.username).sort()).toEqual(["admin", "other"]);
  });

  test("AD-04 ヘッダーの「管理」のリンクは、管理者にだけ出す", async () => {
    await loginAs(other);
    expect(hrefsOf(await RootLayout({ children: null }))).not.toContain("/admin");
    logoutCookie();
    await loginAs(admin);
    expect(hrefsOf(await RootLayout({ children: null }))).toContain("/admin");
  });
});

describe("全体の数", () => {
  test("AD-05 登録ユーザー・いまのおためしユーザー・最近登録した人を数える。おためしユーザーは登録ユーザーに数えない", async () => {
    const old = await createUser({ username: "old" });
    await setCreated(old.id, 40);
    const week = await createUser({ username: "week" });
    await setCreated(week.id, 3);
    await makeGuest();

    const s = await getAdminSummary();
    expect(s.users).toEqual({ registered: 4, new7: 3, new30: 3 });
    expect(s.guests.active).toBe(1);
    expect(s.guests.startsToday).toBe(1);
    expect(s.guests.starts30).toBe(1);
  });

  test("AD-06 使った人は、記憶テストに答えた・勉強時間がある・カードか単語帳を作った登録ユーザーを、1人1回で数える（今日・7日・30日）", async () => {
    const a = await createUser({ username: "a" });
    const b = await createUser({ username: "b" });
    const c = await createUser({ username: "c" });
    // a: 今日、答えて勉強もした（1人と数える）
    const deckA = await createDeck(a.id);
    const cardA = await createCard(deckA);
    await pool.query(`UPDATE decks SET created_at = ${ago(60)} WHERE id = $1`, [deckA]);
    await pool.query(`UPDATE cards SET created_at = ${ago(60)} WHERE id = $1`, [cardA]);
    await review(deckA, cardA, 0);
    await study(a.id, 120, 0);
    // b: 5日前に勉強した
    await study(b.id, 300, 5);
    // c: 20日前にカードを作った
    const deckC = await createDeck(c.id);
    await pool.query(`UPDATE decks SET created_at = ${ago(20)} WHERE id = $1`, [deckC]);
    const cardC = await createCard(deckC);
    await pool.query(`UPDATE cards SET created_at = ${ago(20)} WHERE id = $1`, [cardC]);
    // おためしユーザーが今日使っても、使った人には数えない
    const guest = await makeGuest();
    await study(guest.id, 60, 0);

    const s = await getAdminSummary();
    expect(s.active).toEqual({ today: 1, days7: 2, days30: 3 });
    // 単語帳・カードの数と、この30日の回答数・勉強時間（登録ユーザーの分）
    expect(s.content).toEqual({ decks: 2, cards: 2, reviews30: 1, studySeconds30: 420 });
  });
});

describe("日ごとの推移", () => {
  test("AD-07 直近30日を古い順に1日1行で返す。日本時間の日ごとに、新規登録・おためし開始・使った人・回答数・勉強時間を数える", async () => {
    await setCreated(other.id, 2);
    const deck = await createDeck(other.id);
    const card = await createCard(deck);
    await pool.query(`UPDATE decks SET created_at = ${ago(60)} WHERE id = $1`, [deck]);
    await pool.query(`UPDATE cards SET created_at = ${ago(60)} WHERE id = $1`, [card]);
    await review(deck, card, 2);
    await review(deck, card, 2);
    await study(other.id, 90, 2);
    await study(admin.id, 30, 2);
    await makeGuest();

    const days = await getAdminDaily({ days: 30 });
    expect(days).toHaveLength(30);
    expect(days[0].day).toBe(await jstDay(29));
    expect(days.at(-1).day).toBe(await jstDay(0));

    expect(days.at(-3)).toEqual({ day: await jstDay(2), signups: 1, guestStarts: 0, activeUsers: 2, reviews: 2, studySeconds: 120 });
    // 今日: admin が登録した日（beforeEach）、おためし開始が1回
    expect(days.at(-1)).toMatchObject({ signups: 1, guestStarts: 1, activeUsers: 0 });
    // ほかの日は 0
    expect(days.at(-2)).toEqual({ day: await jstDay(1), signups: 0, guestStarts: 0, activeUsers: 0, reviews: 0, studySeconds: 0 });
  });

  test("AD-08 おためしを始めた回数は、おためしユーザーを消しても残る（だれが始めたかは残さない）", async () => {
    await makeGuest("203.0.113.10");
    await runAction(endGuest());
    await makeGuest("203.0.113.11");
    await pool.query("DELETE FROM users WHERE guest_expires_at IS NOT NULL");
    const { rows } = await pool.query("SELECT * FROM guest_daily");
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(["day", "starts"]);
    expect(rows[0].starts).toBe(2);
    expect((await getAdminDaily({ days: 30 })).at(-1).guestStarts).toBe(2);
  });

  test("AD-09 画面の日ごとの推移には、30日ぶんの数を渡す", async () => {
    await loginAs(admin);
    const page = await AdminPage();
    const props = propsOf(page, DailyTable);
    expect(props.days).toHaveLength(30);
  });
});

const userPage = (id) => AdminUserPage({ params: Promise.resolve({ id: String(id) }) });

describe("利用者の一覧と、利用者ごとの詳しい画面", () => {
  test("AD-10 一覧には、おためしユーザーも入れ、最後に使った（ログインした）順に並べる。数は1人ずつ、その人の分だけ数える", async () => {
    const a = await createUser({ username: "a" });
    const deckA = await createDeck(a.id);
    const cardA = await createCard(deckA);
    await pool.query(`UPDATE decks SET created_at = ${ago(60)} WHERE id = $1`, [deckA]);
    await pool.query(`UPDATE cards SET created_at = ${ago(60)} WHERE id = $1`, [cardA]);
    await review(deckA, cardA, 1);
    await review(deckA, cardA, 3);
    await review(deckA, cardA, 40); // 30日より前（30日の数には入れない）
    await study(a.id, 120, 3);
    await study(other.id, 60, 10);
    const guest = await makeGuest();

    const list = await listAdminUsers();
    // おためし（今ログイン）→ a（きのう答えた）→ other（10日前）→ admin（使っていない）
    expect(list.map((u) => u.username)).toEqual([guest.username, "a", "other", "admin"]);
    expect(list[0].isGuest).toBe(true);
    const byName = Object.fromEntries(list.map((u) => [u.username, u]));
    expect(byName.a).toMatchObject({ isGuest: false, decks: 1, cards: 1, reviews30: 2, studySeconds30: 120, activeDays30: 2 });
    expect(byName.other).toMatchObject({ decks: 0, cards: 0, reviews30: 0, studySeconds30: 60, activeDays30: 1 });
    expect(byName.admin).toMatchObject({ decks: 0, reviews30: 0, studySeconds30: 0, activeDays30: 0, lastActiveAt: null });
  });

  test("AD-11 一覧の ID から、その人の詳しい画面（/admin/users/<id>）へ行ける", async () => {
    const list = await listAdminUsers();
    const hrefs = hrefsOf(UserList({ users: list }));
    expect(hrefs.sort()).toEqual([`/admin/users/${admin.id}`, `/admin/users/${other.id}`].sort());
  });

  test("AD-12 詳しい画面は、管理者でない人には「見つかりません」。ログインしていなければログイン画面へ。いない ID・数でない ID も「見つかりません」", async () => {
    await expect(runAction(userPage(other.id))).resolves.toEqual({ result: null, redirectTo: "/login" });
    await loginAs(other);
    expect(await isNotFound(userPage(other.id))).toBe(true);
    logoutCookie();
    await loginAs(admin);
    expect(await isNotFound(userPage(99999))).toBe(true);
    expect(await isNotFound(userPage("abc"))).toBe(true);
    expect(await isNotFound(userPage("1; DROP TABLE users"))).toBe(true);
    expect(await getAdminUser("0")).toBeNull();
  });

  test("AD-13 詳しい情報: その人の情報・これまでの数・30日の日ごとの数・動き（日と単語帳ごとにまとめる）。ほかの人のデータは入れない", async () => {
    const deck = await createDeck(other.id, { name: "Friends S1" });
    const card = await createCard(deck);
    await pool.query(`UPDATE decks SET created_at = ${ago(5)} WHERE id = $1`, [deck]);
    await pool.query(`UPDATE cards SET created_at = ${ago(5)} WHERE id = $1`, [card]);
    await review(deck, card, 2);
    await review(deck, card, 2);
    await pool.query(`INSERT INTO review_logs (card_id, deck_id, remembered, reviewed_at) VALUES ($1, $2, false, ${ago(2)})`, [card, deck]);
    await study(other.id, 300, 2);
    await loginAs(other);
    // ほかの人（admin）のデータ
    const adminDeck = await createDeck(admin.id, { name: "Admin deck" });
    const adminCard = await createCard(adminDeck);
    await review(adminDeck, adminCard, 2);
    await study(admin.id, 999, 2);

    const data = await getAdminUser(other.id);
    expect(data.user).toMatchObject({ id: other.id, username: "other", guestExpiresAt: null, sessions: 1, apiKeys: 0 });
    expect(data.totals).toMatchObject({ decks: 1, cards: 1, reviews: 3, studySeconds: 300 });
    expect(data.daily).toHaveLength(30);
    expect(data.daily.at(-3)).toEqual({ day: await jstDay(2), reviews: 3, studySeconds: 300, cardsCreated: 0 });
    expect(data.daily.at(-6)).toMatchObject({ day: await jstDay(5), cardsCreated: 1 });

    const types = data.events.map((e) => e.type);
    expect(types[0]).toBe("login");
    const rev = data.events.filter((e) => e.type === "review");
    expect(rev).toHaveLength(1);
    expect(rev[0]).toMatchObject({ deckName: "Friends S1", count: 3, remembered: 2, day: await jstDay(2) });
    expect(data.events.find((e) => e.type === "study")).toMatchObject({ seconds: 300, kind: "vocab" });
    expect(data.events.find((e) => e.type === "cards")).toMatchObject({ count: 1, deckName: "Friends S1" });
    expect(data.events.find((e) => e.type === "deck")).toMatchObject({ deckName: "Friends S1", kind: "video" });
    expect(data.events.some((e) => e.deckName === "Admin deck")).toBe(false);
  });

  test("AD-14 詳しい画面には、動きを文で出す。カードの文などの中身は出さない", async () => {
    const deck = await createDeck(other.id, { name: "Friends S1" });
    const card = await createCard(deck, { front: "A secret sentence." });
    await review(deck, card, 0);
    await pool.query(
      "INSERT INTO study_time (user_id, deck_id, kind, source, seconds) VALUES ($1, $2, 'listening', 'auto', 600)",
      [other.id, deck]
    );
    await loginAs(admin);
    const text = textOf(await userPage(other.id));
    expect(text).toContain("other");
    expect(text).toContain("この人について");
    expect(text).toContain("「Friends S1」で記憶テストに 1 問答えた（覚えている 1・覚えていない 0）");
    expect(text).toContain("「Friends S1」にカードを 1 枚作った");
    expect(text).toContain("「Friends S1」でリスニング");
    expect(text).not.toContain("A secret sentence.");
  });
});
