-- 復習の間隔を、カードごとの覚え具合から決める（FSRS）ための値。
-- 安定度（stability: 思い出せる確率が 90% に下がるまでの日数）と、難しさ（difficulty: 1〜10）。まだ答えていないカードは NULL
ALTER TABLE cards ADD COLUMN fsrs_stability REAL, ADD COLUMN fsrs_difficulty REAL;
-- 答えを取り消すときに戻す値
ALTER TABLE review_logs ADD COLUMN prev_stability REAL, ADD COLUMN prev_difficulty REAL;
-- 復習の間隔の決め方。fixed = 決まった間隔（1日→3日→1週間…）、fsrs = カードごとに合わせる
ALTER TABLE settings ADD COLUMN scheduler TEXT NOT NULL DEFAULT 'fixed' CHECK (scheduler IN ('fixed', 'fsrs'));
