import Link from "next/link";
import { formatDuration } from "@/lib/studyClock";
import { formatDate, formatDateTime } from "./format";

// 管理者の画面の「利用者の一覧」。ID を押すと、その人の詳しい画面（/admin/users/<id>）を開く。
// users: listAdminUsers() の値
export default function UserList({ users }) {
  if (users.length === 0) return <p className="note">まだ利用者がいません。</p>;
  return (
    <div className="table-view admin-users">
      <table>
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">最後に使った</th>
            <th scope="col">30日で使った日</th>
            <th scope="col">30日の回答数</th>
            <th scope="col">30日の勉強時間</th>
            <th scope="col">単語帳</th>
            <th scope="col">カード</th>
            <th scope="col">登録した日</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <th scope="row">
                <Link href={`/admin/users/${u.id}`}>{u.username}</Link>
                {u.isGuest && <span className="badge">おためし</span>}
                {u.displayName && <small className="admin-display-name">{u.displayName}</small>}
              </th>
              <td>{formatDateTime(u.lastActiveAt, "まだ")}</td>
              <td>{u.activeDays30}日</td>
              <td>{u.reviews30}</td>
              <td>{formatDuration(u.studySeconds30)}</td>
              <td>{u.decks}</td>
              <td>{u.cards}</td>
              <td>{formatDate(u.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
