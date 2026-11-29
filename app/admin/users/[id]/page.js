import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getAdminUser } from "@/lib/adminUsers";
import { formatDuration } from "@/lib/studyClock";
import { TERMS_VERSION } from "@/lib/terms";
import { formatDate, formatDateTime, formatTime } from "../../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "利用者 | 管理 | フラッシュカード" };

const DAYS = 30;

// 動き1つを、やさしい文にする
function describe(e) {
  const deck = e.deckName ? `「${e.deckName}」` : "";
  switch (e.type) {
    case "review":
      return `${deck}で記憶テストに ${e.count} 問答えた（覚えている ${e.remembered}・覚えていない ${e.count - e.remembered}）`;
    case "study": {
      const what = e.kind === "listening" ? "リスニング" : "単語の勉強";
      return `${deck || ""}${deck ? "で" : ""}${what} ${formatDuration(e.seconds)}`;
    }
    case "cards":
      return `${deck}にカードを ${e.count} 枚作った`;
    case "deck":
      return `${e.kind === "story" ? "物語の" : ""}単語帳${deck}を作った`;
    case "login":
      return "ログインした";
    default:
      return e.type;
  }
}

const dayLabel = (day) => {
  const [, m, d] = day.split("-");
  return `${Number(m)}/${Number(d)}`;
};

// 管理者の画面の、利用者1人の詳しい画面（/admin/users/<id>）。
// その人の情報・これまでの数・直近30日の日ごとの数と、日ごとの動き（何をしたか）を出す
export default async function AdminUserPage({ params }) {
  await requireAdmin();
  const { id } = await params;
  const data = await getAdminUser(id, { days: DAYS });
  if (!data) notFound();
  const { user: u, totals: t, daily, events } = data;

  const terms =
    u.termsVersion == null
      ? "まだ同意していない"
      : `第${u.termsVersion}版に同意（${formatDate(u.termsAgreedAt)}）${u.termsVersion === TERMS_VERSION ? "" : "・今の版にはまだ"}`;
  const profile = [
    ["ID", u.username],
    ["表示名", u.displayName ?? "まだ決めていない"],
    ["種類", u.guestExpiresAt ? `おためし（${formatDateTime(u.guestExpiresAt)} に消える）` : "登録ユーザー"],
    ["登録した日時", formatDateTime(u.createdAt)],
    ["最後に使った日時", formatDateTime(t.lastActiveAt, "まだ")],
    ["最後にログインした日時", formatDateTime(u.lastLoginAt, "記録なし")],
    ["ログイン中の端末", `${u.sessions} 台`],
    ["パスキー", `${u.passkeys} 個`],
    ["復旧コード", u.hasRecoveryCode ? "作ってある" : "まだ"],
    ["API の鍵", `${u.apiKeys} 個`],
    ["利用規約", terms],
  ];
  const tiles = [
    { label: "単語帳", value: t.decks, sub: t.published ? `公開 ${t.published}` : null },
    { label: "カード", value: t.cards },
    { label: "回答数（全部）", value: t.reviews },
    { label: "勉強時間（全部）", value: formatDuration(t.studySeconds) },
  ];

  // 動きを日ごとに分ける（新しい日が上）
  const byDay = [];
  for (const e of events) {
    const last = byDay.at(-1);
    if (last && last.day === e.day) last.items.push(e);
    else byDay.push({ day: e.day, items: [e] });
  }
  const max = Math.max(1, ...daily.map((d) => d.reviews));

  return (
    <main className="stats-page admin-page admin-user-page">
      <p className="back-link">
        <Link href="/admin">← 管理に戻る</Link>
      </p>
      <h1>
        {u.username}
        {u.guestExpiresAt && <span className="badge">おためし</span>}
      </h1>
      <p className="note">
        日時は日本時間です。ページを開いた記録は取っていないので、記憶テスト・勉強時間・カードや単語帳を作ったこと・ログインから、動きを出します。
        同じ日・同じ単語帳の動きは1行にまとめ、時刻はその日の最後のものを出します。カードの文などの中身は出しません。
      </p>

      <section aria-labelledby="admin-user-profile">
        <h2 id="admin-user-profile">この人について</h2>
        <dl className="admin-profile">
          {profile.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="admin-user-totals">
        <h2 id="admin-user-totals">これまでの数</h2>
        <div className="stat-tiles">
          {tiles.map((x) => (
            <div key={x.label} className="stat-tile">
              <span className="stat-label">{x.label}</span>
              <span className="stat-value">{x.value}</span>
              {x.sub && <span className="stat-sub">{x.sub}</span>}
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="admin-user-daily">
        <h2 id="admin-user-daily">日ごとの回答数（直近{DAYS}日）</h2>
        <div
          className="daily-chart admin-chart"
          style={{ gridTemplateColumns: `repeat(${daily.length}, 1fr)` }}
          role="img"
          aria-label="日ごとの回答数"
        >
          {daily.map((d, i) => (
            <div
              key={d.day}
              className="day"
              data-tip={`${dayLabel(d.day)}: 回答 ${d.reviews}・勉強 ${formatDuration(d.studySeconds)}・カード ${d.cardsCreated}`}
            >
              <div className="day-plot">
                {d.reviews > 0 && <small className="day-total">{d.reviews}</small>}
                {d.reviews > 0 && <span className="col admin-col" style={{ height: `${(d.reviews / max) * 100}%` }} />}
              </div>
              <span className="day-label">{i % 5 === 0 || i === daily.length - 1 ? Number(d.day.slice(8)) : ""}</span>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="admin-user-events">
        <h2 id="admin-user-events">動き（直近{DAYS}日）</h2>
        {byDay.length === 0 ? (
          <p className="note">この{DAYS}日の動きはありません。</p>
        ) : (
          <ol className="admin-events">
            {byDay.map((g) => (
              <li key={g.day}>
                <h3>{dayLabel(g.day)}</h3>
                <ul>
                  {g.items.map((e, i) => (
                    <li key={i} className={`admin-event admin-event-${e.type}`}>
                      <time dateTime={new Date(e.at).toISOString()}>{formatTime(e.at)}</time>
                      <span>{describe(e)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
