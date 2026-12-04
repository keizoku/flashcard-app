import { beforeEach, describe, expect, test } from "vitest";
import { subscribePush, unsubscribePush } from "@/app/settings/actions";
import { pool } from "@/lib/db";
import { countSubscriptions, MAX_SUBSCRIPTIONS_PER_USER, sendDailyReminders } from "@/lib/push";
import { createCard, createDeck, createUser, loginAs, resetDb } from "../helpers.js";

let me;
beforeEach(async () => {
  await resetDb();
  me = await createUser();
  await loginAs(me);
});

const sub = (n = 1) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: "p".repeat(80), auth: "a".repeat(20) } });

describe("毎日のお知らせ", () => {
  test("PN-01 送り先を保存・削除できる。https でない・鍵のない送り先は保存しない。1人10台まで", async () => {
    expect(await subscribePush(sub(1))).toEqual({ error: null });
    expect(await subscribePush(sub(1))).toEqual({ error: null }); // 同じ端末は1つのまま
    expect(await countSubscriptions(me.id)).toBe(1);
    expect((await subscribePush({ endpoint: "http://x", keys: { p256dh: "p", auth: "a" } })).error).toBeTruthy();
    expect((await subscribePush({ endpoint: "https://x" })).error).toBeTruthy();
    for (let i = 2; i <= MAX_SUBSCRIPTIONS_PER_USER; i++) await subscribePush(sub(i));
    expect((await subscribePush(sub(99))).error).toContain("10 台まで");
    await unsubscribePush(sub(1).endpoint);
    expect(await countSubscriptions(me.id)).toBe(MAX_SUBSCRIPTIONS_PER_USER - 1);
  });

  test("PN-02 今日のカードがある人にだけ、枚数を1日1回送る。何回呼ばれても、同じ日は送らない", async () => {
    await subscribePush(sub(1));
    await createCard(await createDeck(me.id));
    const other = await createUser({ username: "other" });
    await loginAs(other);
    await subscribePush(sub(2)); // カードのない人
    const sent = [];
    const send = async (s, payload) => sent.push([s.endpoint, JSON.parse(payload).body]);
    expect(await sendDailyReminders({ send })).toEqual({ sent: 1 });
    expect(sent).toEqual([["https://push.example/1", "今日のカードが 1 枚あります。"]]);
    expect(await sendDailyReminders({ send })).toEqual({ sent: 0 });
  });

  test("PN-03 端末でやめた送り先（404・410 が返る）は消す。そのほかの失敗では消さない", async () => {
    await subscribePush(sub(1));
    await subscribePush(sub(2));
    await createCard(await createDeck(me.id));
    const send = async (s) => {
      throw Object.assign(new Error("x"), { statusCode: s.endpoint.endsWith("1") ? 410 : 500 });
    };
    expect(await sendDailyReminders({ send })).toEqual({ sent: 0 });
    const { rows } = await pool.query("SELECT endpoint FROM push_subscriptions");
    expect(rows.map((r) => r.endpoint)).toEqual(["https://push.example/2"]);
  });

  test("PN-04 ほかの人の送り先は消せない", async () => {
    await subscribePush(sub(1));
    const other = await createUser({ username: "other" });
    await loginAs(other);
    await unsubscribePush(sub(1).endpoint);
    expect(await countSubscriptions(me.id)).toBe(1);
  });

  test("PN-05 鍵（VAPID）が設定されていなければ送らない", async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    expect(await sendDailyReminders()).toEqual({ sent: 0, skipped: "no-keys" });
  });
});
