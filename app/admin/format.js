// 管理者の画面で使う、日時の書き方（日本時間）
const fmt = (opts) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", ...opts });
const DATE = fmt({ year: "numeric", month: "numeric", day: "numeric" });
const DATETIME = fmt({ year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const TIME = fmt({ hour: "2-digit", minute: "2-digit" });

export const formatDate = (d, empty = "—") => (d ? DATE.format(new Date(d)) : empty);
export const formatDateTime = (d, empty = "—") => (d ? DATETIME.format(new Date(d)) : empty);
export const formatTime = (d) => (d ? TIME.format(new Date(d)) : "");
