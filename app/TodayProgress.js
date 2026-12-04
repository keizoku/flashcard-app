// 一覧の上の「続けた日数」と「今日の分」。今日の分 = 今日答えた数 ＋ 残りの枚数
export default function TodayProgress({ streak, dueTotal }) {
  const goal = streak.answeredToday + dueTotal;
  if (goal === 0 && streak.days === 0) return null;
  const percent = goal === 0 ? 100 : Math.round((streak.answeredToday / goal) * 100);
  return (
    <section className="today-progress" aria-label="今日の学習">
      <p className="streak">
        {streak.days > 0 ? (
          <>
            <strong>{streak.days}日</strong> 続けています
            {!streak.studiedToday && <span className="note small">（今日学習すると {streak.days + 1}日に）</span>}
          </>
        ) : (
          "今日から続けてみましょう"
        )}
      </p>
      <div className="today-goal">
        <span>
          今日の分 {streak.answeredToday} / {goal} 枚{dueTotal === 0 && goal > 0 && "　おつかれさまでした"}
        </span>
        <span className="goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ width: `${percent}%` }} />
        </span>
      </div>
    </section>
  );
}
