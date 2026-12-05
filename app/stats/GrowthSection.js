// 覚えた語の数の伸び: 覚えたカードの累計と、月ごとの数（棒）、1つ上のレベルの段の進み具合
export default function GrowthSection({ months, band }) {
  const last = months.at(-1);
  const bandPercent = band.size ? Math.round((band.known / band.size) * 100) : 0;
  return (
    <section aria-labelledby="growth">
      <h2 id="growth">覚えた語の伸び</h2>
      <p className="note small">
        これまでに覚えたカード（3回続けて「覚えている」）: <strong>{last?.total ?? 0}</strong> 枚・今月 {last?.learned ?? 0} 枚
      </p>
      <h3 className="growth-title">これまでの合計（累計）</h3>
      <MonthChart months={months} value={(m) => m.total} label="月ごとの、覚えたカードの累計" tip={(m) => `合計 ${m.total} 枚（この月 ${m.learned} 枚）`} />
      <h3 className="growth-title">その月に覚えた数</h3>
      <MonthChart months={months} value={(m) => m.learned} label="月ごとに覚えたカードの数" tip={(m) => `${m.learned} 枚（合計 ${m.total} 枚）`} />
      <details className="table-view">
        <summary>表で見る</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">月</th>
              <th scope="col">覚えた</th>
              <th scope="col">累計</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <th scope="row">{m.month}</th>
                <td>{m.learned}</td>
                <td>{m.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <h3 className="band-title">次のレベルまで</h3>
      <p className="note small">
        {band.label} のうち、知っている語（「知ってる」・覚えた語）: <strong>{band.known.toLocaleString()}</strong> /{" "}
        {band.size.toLocaleString()} 語（{bandPercent}%）
      </p>
      <span className="goal-bar band-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bandPercent}>
        <span style={{ width: `${bandPercent}%` }} />
      </span>
    </section>
  );
}

// 月ごとの棒。value(m) の値を、12か月で一番大きい値を高さいっぱいにして描く
function MonthChart({ months, value, label, tip }) {
  const max = Math.max(1, ...months.map(value));
  return (
    <div className="daily-chart growth-chart" role="img" aria-label={label}>
      {months.map((m) => {
        const [y, mo] = m.month.split("-");
        const v = value(m);
        return (
          <div key={m.month} className="day" data-tip={`${y}年${Number(mo)}月: ${tip(m)}`}>
            <div className="day-plot">
              {v > 0 && <small className="day-total">{v}</small>}
              {v > 0 && <span className="col status-learned" style={{ height: `${(v / max) * 100}%` }} />}
            </div>
            <span className="day-label">{Number(mo)}月</span>
          </div>
        );
      })}
    </div>
  );
}
