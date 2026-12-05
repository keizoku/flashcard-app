-- 最後に使った日時。6か月（180日）使わなかったアカウントは、自動で削除する。
-- 前からいる人は、この決まりを始めた日（このマイグレーションを当てた日）から数える
ALTER TABLE users ADD COLUMN last_active_at TIMESTAMPTZ NOT NULL DEFAULT now();
-- 削除の予告（お知らせ）を送った日時。また使ったら NULL に戻す
ALTER TABLE users ADD COLUMN inactive_warned_at TIMESTAMPTZ;
CREATE INDEX users_last_active_idx ON users (last_active_at);
