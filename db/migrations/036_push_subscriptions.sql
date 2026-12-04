-- 毎日のお知らせ（Web プッシュ）の送り先。端末（ブラウザ）ごとに1行
CREATE TABLE push_subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 最後にお知らせを送った日（日本時間、朝4時区切り）。1日1回までにする
  last_sent_on DATE
);
CREATE INDEX push_subscriptions_user_id_idx ON push_subscriptions (user_id);
