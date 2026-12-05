import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GET as cleanupRoute } from "@/app/api/cron/cleanup-guests/route";
import { deleteAccount } from "@/app/auth/actions";
import { deleteInactiveUsers, INACTIVE_DAYS, touchActivity, WARN_DAYS_BEFORE, warnInactiveUsers } from "@/lib/accountLifecycle";
import { getCurrentUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { createGuest } from "@/lib/guest";
import { copyPublicDeck, setDeckPublished, setDisplayName } from "@/lib/sharing";
import { createCard, createDeck, createUser, formData, loginAs, PASSWORD, resetDb, runAction } from "../helpers.js";

// 退会（自分でアカウントを消す）と、6か月使っていないアカウントの自動削除

let me, other;
beforeEach(async () => {
  await resetDb();
  me = await createUser({ username: "me" });
  other = await createUser({ username: "other" });
});
afterEach(() => vi.unstubAllEnvs());

const count = async (sql, params = []) => (await pool.query(sql, params)).rows[0].n;
const exists = async (id) => (await count("SELECT count(*)::int AS n FROM users WHERE id = $1", [id])) === 1;
const idleFor = (id, days) =>
  pool.query("UPDATE users SET last_active_at = now() - make_interval(days => $2) WHERE id = $1", [id, days]);
const sub = (n) => ({ endpoint: `https://push.example/${n}`, p256dh: "p".repeat(80), auth: "a".repeat(20) });
const addSub = (userId, n) => {
  const s = sub(n);
  return pool.query("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)", [
    userId,
    s.endpoint,
    s.p256dh,
    s.auth,
  ]);
};

// 単語帳・カード・学習の記録・設定を持たせる
async function withData(userId) {
  const deck = await createDeck(userId, { name: `deck-${userId}` });
  await createCard(deck, { front: "I figured it out.", targets: [{ word: "figure sth out", form: "figured it out" }] });
  await pool.query("INSERT INTO known_words (user_id, word) VALUES ($1, 'apple')", [userId]);
  return deck;
}

describe("退会", () => {
  test("DL-01 パスワードと確認のチェックで、アカウントと単語帳・カード・学習の記録を消してログアウトし、ログインの画面へ。ほかの人のデータは残る", async () => {
    const myDeck = await withData(me.id);
    const otherDeck = await withData(other.id);
    await loginAs(me);
    const { redirectTo } = await runAction(deleteAccount({}, formData({ password: PASSWORD, confirm: "on" })));
    expect(redirectTo).toBe("/login?deleted=1");
    expect(await exists(me.id)).toBe(false);
    expect(await count("SELECT count(*)::int AS n FROM cards WHERE deck_id = $1", [myDeck])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM known_words WHERE user_id = $1", [me.id])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM user_sessions WHERE user_id = $1", [me.id])).toBe(0);
    expect(await getCurrentUser()).toBeNull();
    // ほかの人のもの
    expect(await exists(other.id)).toBe(true);
    expect(await count("SELECT count(*)::int AS n FROM cards WHERE deck_id = $1", [otherDeck])).toBe(1);
    expect(await count("SELECT count(*)::int AS n FROM known_words WHERE user_id = $1", [other.id])).toBe(1);
  });

  test("DL-02 パスワードが違う・確認のチェックがない・おためし中のときは、何も消さない", async () => {
    await loginAs(me);
    expect((await runAction(deleteAccount({}, formData({ password: "wrong-password", confirm: "on" })))).result).toEqual({
      error: "パスワードが違います",
    });
    expect((await runAction(deleteAccount({}, formData({ password: PASSWORD })))).result.error).toContain("確認のチェック");
    expect(await exists(me.id)).toBe(true);
    expect((await getCurrentUser())?.id).toBe(me.id);

    const g = await createGuest({ ip: "192.0.2.40" });
    await loginAs(g.user);
    const r = await runAction(deleteAccount({}, formData({ password: PASSWORD, confirm: "on" })));
    expect(r.result.error).toContain("おためしを終える");
    expect(await exists(g.user.id)).toBe(true);
  });

  test("DL-03 公開していた単語帳は消えるが、ほかの人が取り込んだコピーは残る", async () => {
    await setDisplayName(me.id, "Me");
    const deck = await withData(me.id);
    expect(await setDeckPublished(me.id, deck, true)).toEqual({ ok: true });
    await copyPublicDeck(other.id, deck);
    await loginAs(me);
    await runAction(deleteAccount({}, formData({ password: PASSWORD, confirm: "on" })));
    expect(await count("SELECT count(*)::int AS n FROM decks WHERE id = $1", [deck])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM decks WHERE user_id = $1", [other.id])).toBe(1);
    expect(await count("SELECT count(*)::int AS n FROM decks WHERE user_id = $1 AND source_deck_id IS NULL", [other.id])).toBe(1);
  });
});

describe("使っていないアカウントの自動削除", () => {
  test("DL-04 使った日時は1時間に1回だけ書き直し、予告の記録を取り消す。画面を開くと使ったことになる", async () => {
    await pool.query("UPDATE users SET last_active_at = now() - interval '30 minutes' WHERE id = $1", [me.id]);
    const before = (await pool.query("SELECT last_active_at FROM users WHERE id = $1", [me.id])).rows[0].last_active_at;
    await touchActivity(me.id);
    expect((await pool.query("SELECT last_active_at FROM users WHERE id = $1", [me.id])).rows[0].last_active_at).toEqual(before);

    await idleFor(me.id, 160);
    await pool.query("UPDATE users SET inactive_warned_at = now() WHERE id = $1", [me.id]);
    await idleFor(other.id, 160);
    await loginAs(me);
    await getCurrentUser();
    const row = (await pool.query("SELECT last_active_at > now() - interval '1 minute' AS fresh, inactive_warned_at FROM users WHERE id = $1", [me.id])).rows[0];
    expect(row).toEqual({ fresh: true, inactive_warned_at: null });
    // ほかの人の日時は変わらない
    expect(await count("SELECT count(*)::int AS n FROM users WHERE id = $1 AND last_active_at < now() - interval '159 days'", [other.id])).toBe(1);
  });

  test("DL-05 180日より長く使っていない人だけ消す。管理者とおためしの人は消さない", async () => {
    vi.stubEnv("ADMIN_USERNAMES", "Boss");
    const boss = await createUser({ username: "boss" });
    const recent = await createUser({ username: "recent" });
    const g = await createGuest({ ip: "192.0.2.41" });
    await withData(me.id);
    for (const u of [me, boss, g.user]) await idleFor(u.id, INACTIVE_DAYS + 1);
    await idleFor(recent.id, INACTIVE_DAYS - 1);
    expect(await deleteInactiveUsers()).toBe(1);
    expect(await exists(me.id)).toBe(false);
    expect(await count("SELECT count(*)::int AS n FROM decks WHERE user_id = $1", [me.id])).toBe(0);
    for (const u of [other, boss, recent, g.user]) expect(await exists(u.id)).toBe(true);
    expect(await deleteInactiveUsers()).toBe(0);
  });

  test("DL-06 消す30日前を過ぎた人に、お知らせで1回だけ予告する。送り先のない人・管理者には送らない。使ったら、また予告できる", async () => {
    vi.stubEnv("ADMIN_USERNAMES", "boss");
    const boss = await createUser({ username: "boss" });
    const noSub = await createUser({ username: "nosub" });
    const soon = INACTIVE_DAYS - WARN_DAYS_BEFORE + 1;
    for (const u of [me, boss, noSub]) await idleFor(u.id, soon);
    await idleFor(other.id, soon - 2); // まだ予告の日ではない
    await addSub(me.id, 1);
    await addSub(me.id, 2);
    await addSub(boss.id, 3);
    await addSub(other.id, 4);

    const sent = [];
    const send = async (s, payload) => {
      sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) });
      if (s.endpoint.endsWith("/2")) throw new Error("gone"); // 届かない端末があっても続ける
    };
    expect(await warnInactiveUsers(send)).toBe(1);
    expect(sent.map((s) => s.endpoint)).toEqual([sub(1).endpoint, sub(2).endpoint]);
    expect(sent[0].payload.title).toBe("アカウントの削除の予告");
    expect(await warnInactiveUsers(send)).toBe(0);
    expect(sent).toHaveLength(2);

    // 使ったら予告の記録が消え、また来なくなる日まで予告されない。また放っておくと、予告できる
    await pool.query("UPDATE users SET last_active_at = now() - interval '2 hours' WHERE id = $1", [me.id]);
    await touchActivity(me.id);
    expect(await warnInactiveUsers(send)).toBe(0);
    await idleFor(me.id, soon);
    expect(await warnInactiveUsers(send)).toBe(1);
  });

  test("DL-07 1日1回の片付け（/api/cron/cleanup-guests）で、使っていない人も消す。お知らせの鍵がなければ、予告は送らない", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    await idleFor(me.id, INACTIVE_DAYS + 5);
    await idleFor(other.id, INACTIVE_DAYS - 10);
    await addSub(other.id, 1);
    const res = await cleanupRoute();
    expect(await res.json()).toEqual({ deleted: 0, forgotten: 0, disconnected: 0, inactiveDeleted: 1, warned: 0 });
    expect(await exists(me.id)).toBe(false);
    expect(await exists(other.id)).toBe(true);
    expect(await count("SELECT count(*)::int AS n FROM users WHERE id = $1 AND inactive_warned_at IS NULL", [other.id])).toBe(1);
  });
});
