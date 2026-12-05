import "server-only";
import webpush from "web-push";
import { appOrigin } from "./appUrl.js";
import { pool } from "./db.js";
import { dueCountsByDeck } from "./due.js";
import { DAY_START_HOUR, TIME_ZONE } from "./review.js";

// 毎日のお知らせ（Web プッシュ）。「今日のカードが N 枚あります」を1日1回送る。
// 送るための鍵（VAPID）は環境変数に入れる。入っていなければ、お知らせは使えない（設定の画面にもそう出す）。
// 外部の有料サービスは使わない（ブラウザの会社のプッシュの窓口に直接送る）

export const MAX_SUBSCRIPTIONS_PER_USER = 10;

export function pushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configured() {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  // 送り主の連絡先（https の URL）。手元（http://localhost）では、決まった仮の URL にする
  const origin = appOrigin();
  webpush.setVapidDetails(origin.startsWith("https:") ? origin : "https://localhost", pub, priv);
  return true;
}

// 送り先を保存する。同じ端末（endpoint）なら持ち主を付け替える
export async function saveSubscription(userId, sub) {
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (!/^https:\/\/[^\s]{1,2000}$/.test(endpoint) || typeof p256dh !== "string" || typeof auth !== "string") {
    return { error: "お知らせの登録に失敗しました" };
  }
  if (p256dh.length > 200 || auth.length > 100) return { error: "お知らせの登録に失敗しました" };
  const { rows } = await pool.query(
    "SELECT COUNT(*)::int AS n FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2",
    [userId, endpoint]
  );
  if (rows[0].n >= MAX_SUBSCRIPTIONS_PER_USER) return { error: `お知らせを受け取る端末は ${MAX_SUBSCRIPTIONS_PER_USER} 台までです` };
  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [userId, endpoint, p256dh, auth]
  );
  return { error: null };
}

export async function deleteSubscription(userId, endpoint) {
  await pool.query("DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2", [userId, String(endpoint ?? "")]);
}

export async function countSubscriptions(userId) {
  const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM push_subscriptions WHERE user_id = $1", [userId]);
  return rows[0].n;
}

// 今日まだ送っていない送り先に、今日の枚数を送る（Cron が1日1回呼ぶ。何回呼ばれても、1日1回まで）。
// send: テストで差し替える（ふだんは web-push で送る）
// お知らせを送る関数。鍵がなければ null
export function pushSender() {
  return configured() ? (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 6 * 3600 }) : null;
}

export async function sendDailyReminders({ send = null } = {}) {
  const sender = send ?? pushSender();
  if (!sender) return { sent: 0, skipped: "no-keys" };
  const today = `((now() AT TIME ZONE '${TIME_ZONE}') - make_interval(hours => ${DAY_START_HOUR}))::date`;
  const { rows } = await pool.query(
    `SELECT id, user_id, endpoint, p256dh, auth FROM push_subscriptions
     WHERE last_sent_on IS NULL OR last_sent_on < ${today} ORDER BY user_id, id`
  );
  const dueByUser = new Map();
  let sent = 0;
  for (const s of rows) {
    if (!dueByUser.has(s.user_id)) {
      const counts = await dueCountsByDeck(s.user_id);
      dueByUser.set(s.user_id, [...counts.values()].reduce((a, b) => a + b, 0));
    }
    const due = dueByUser.get(s.user_id);
    await pool.query(`UPDATE push_subscriptions SET last_sent_on = ${today} WHERE id = $1`, [s.id]);
    if (due === 0) continue;
    const payload = JSON.stringify({ title: "今日のカード", body: `今日のカードが ${due} 枚あります。`, url: "/" });
    try {
      await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      sent++;
    } catch (err) {
      // 端末でお知らせをやめた・アプリを消したときは、送り先を消す
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        await pool.query("DELETE FROM push_subscriptions WHERE id = $1", [s.id]);
      }
    }
  }
  return { sent };
}
