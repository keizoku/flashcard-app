import "server-only";
import { pool } from "./db.js";
import { verifyPassword } from "./password.js";

// アカウントを消す: 自分で退会する・長く使っていないアカウントを自動で消す。
// どちらも、アカウントごと消す（単語帳・カード・学習の記録・設定・セッション・パスキー・API の鍵・お知らせの送り先も、
// ON DELETE CASCADE で消える。機能の要望は、だれが出したかだけを消して残す）。
// 公開していた単語帳は、みんなの単語帳から消える（ほかの人が取り込んだコピーは残る）

export const INACTIVE_DAYS = 180; // これだけ使わなかったら消す（6か月）
export const WARN_DAYS_BEFORE = 30; // 消す何日前に予告するか（お知らせを受け取っている人だけ）
const TOUCH_INTERVAL = "1 hour"; // 最後に使った日時は、1時間に1回だけ書き直す（毎回は書かない）

// 使ったことを記録する（画面を開いた・AI のアプリから使った）。予告を送っていたら、取り消す
export async function touchActivity(userId) {
  await pool.query(
    `UPDATE users SET last_active_at = now(), inactive_warned_at = NULL
     WHERE id = $1 AND last_active_at < now() - interval '${TOUCH_INTERVAL}'`,
    [userId]
  );
}

// 自分で退会する。今のパスワードを確かめてから消す → { error: null } / { error }
export async function deleteOwnAccount(userId, password) {
  const { rows } = await pool.query("SELECT password_hash, guest_expires_at FROM users WHERE id = $1", [userId]);
  const user = rows[0];
  if (!user) return { error: "アカウントが見つかりません" };
  if (user.guest_expires_at) return { error: "おためし中は「おためしを終える」で削除できます" };
  if (!(await verifyPassword(String(password ?? ""), user.password_hash))) return { error: "パスワードが違います" };
  await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  return { error: null };
}

// 管理者（ADMIN_USERNAMES）のログインの ID。自動では消さない
function adminUsernames() {
  return String(process.env.ADMIN_USERNAMES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

// INACTIVE_DAYS 日使っていないアカウントを消す（おためしユーザー・管理者は除く）→ 消した数
export async function deleteInactiveUsers() {
  const { rowCount } = await pool.query(
    `DELETE FROM users
     WHERE guest_expires_at IS NULL
       AND last_active_at < now() - make_interval(days => $1::int)
       AND NOT (lower(username) = ANY($2::text[]))`,
    [INACTIVE_DAYS, adminUsernames()]
  );
  return rowCount;
}

// 消す日が近い人（あと WARN_DAYS_BEFORE 日）に、1回だけ予告を送る（お知らせを受け取っている端末だけ）。
// send(subscription, payload): お知らせを送る関数（lib/push.js）→ 送った人数
export async function warnInactiveUsers(send) {
  const { rows } = await pool.query(
    `SELECT u.id FROM users u
     WHERE u.guest_expires_at IS NULL AND u.inactive_warned_at IS NULL
       AND u.last_active_at < now() - make_interval(days => $1::int)
       AND NOT (lower(u.username) = ANY($2::text[]))
       AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id)`,
    [INACTIVE_DAYS - WARN_DAYS_BEFORE, adminUsernames()]
  );
  let warned = 0;
  for (const { id } of rows) {
    await pool.query("UPDATE users SET inactive_warned_at = now() WHERE id = $1", [id]);
    const { rows: subs } = await pool.query("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1", [id]);
    const payload = JSON.stringify({
      title: "アカウントの削除の予告",
      body: `しばらく使われていないので、${WARN_DAYS_BEFORE}日ほどでアカウントと単語帳が削除されます。続けて使うときは、アプリを開いてください。`,
      url: "/",
    });
    for (const s of subs) {
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      } catch {
        // 届かなくても続ける（届かない送り先は、毎日のお知らせのときに消す）
      }
    }
    warned++;
  }
  return warned;
}
