import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import {
  categoryLabel,
  deviceLabel,
  getRequestSummary,
  importanceLabel,
  kindLabel,
  listFeatureRequests,
  REQUEST_CATEGORIES,
  REQUEST_KINDS,
} from "@/lib/featureRequests";
import { formatDateTime } from "../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "機能の要望 | 管理 | フラッシュカード" };

const pick = (list, v) => (list.some((x) => x.value === v) ? v : null);

// 管理者の画面の「機能の要望」（/admin/requests）。分類ごとの数と、要望の一覧（分類・種類で絞れる）
export default async function AdminRequestsPage({ searchParams }) {
  await requireAdmin();
  const sp = (await searchParams) ?? {};
  const category = pick(REQUEST_CATEGORIES, sp.category);
  const kind = pick(REQUEST_KINDS, sp.kind);
  const [summary, list] = await Promise.all([getRequestSummary(), listFeatureRequests({ category, kind })]);
  const href = (c, k) => {
    const q = new URLSearchParams();
    if (c) q.set("category", c);
    if (k) q.set("kind", k);
    const s = q.toString();
    return s ? `/admin/requests?${s}` : "/admin/requests";
  };

  return (
    <main className="stats-page admin-page admin-requests-page">
      <p className="back-link">
        <Link href="/admin">← 管理に戻る</Link>
      </p>
      <h1>機能の要望（{summary.total}件）</h1>
      <p className="note">
        利用者が <Link href="/requests">/requests</Link> から送った要望です。返事はしない決まりなので、まとめて読むためのものです。
        「重み」は大事さ（1〜3）の合計で、多い順に並べます。
      </p>

      <section aria-labelledby="req-summary">
        <h2 id="req-summary">分類ごとの数</h2>
        {summary.byCategory.length === 0 ? (
          <p className="note">まだ要望はありません。</p>
        ) : (
          <div className="table-view">
            <table>
              <thead>
                <tr>
                  <th scope="col">分類</th>
                  <th scope="col">件数</th>
                  <th scope="col">重み</th>
                  <th scope="col">30日</th>
                  {REQUEST_KINDS.map((k) => (
                    <th key={k.value} scope="col">
                      {k.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.byCategory.map((c) => (
                  <tr key={c.category}>
                    <th scope="row">
                      <Link href={href(c.category, null)}>{c.label}</Link>
                    </th>
                    <td>{c.count}</td>
                    <td>{c.weight}</td>
                    <td>{c.recent}</td>
                    {REQUEST_KINDS.map((k) => (
                      <td key={k.value}>
                        {c.kinds[k.value] ? <Link href={href(c.category, k.value)}>{c.kinds[k.value]}</Link> : 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="req-list">
        <h2 id="req-list">
          要望の一覧
          {(category || kind) && (
            <small className="req-filter">
              {[category && categoryLabel(category), kind && kindLabel(kind)].filter(Boolean).join(" / ")}（
              <Link href="/admin/requests">絞り込みをやめる</Link>）
            </small>
          )}
        </h2>
        {list.length === 0 ? (
          <p className="note">あてはまる要望はありません。</p>
        ) : (
          <ul className="req-list">
            {list.map((r) => (
              <li key={r.id} className={`req req-importance-${r.importance}`}>
                <p className="req-meta">
                  <span className="badge">{categoryLabel(r.category)}</span>
                  <span className="badge">{kindLabel(r.kind)}</span>
                  <span className="req-importance">{importanceLabel(r.importance)}</span>
                </p>
                <dl>
                  <dt>困るとき</dt>
                  <dd>{r.situation}</dd>
                  <dt>うれしいこと</dt>
                  <dd>{r.wish}</dd>
                </dl>
                <p className="req-foot">
                  {formatDateTime(r.createdAt)}
                  {r.devices.length > 0 && `・${r.devices.map(deviceLabel).join("・")}`}
                  {"・"}
                  {r.userId ? <Link href={`/admin/users/${r.userId}`}>{r.username}</Link> : "ログインしていない人"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
