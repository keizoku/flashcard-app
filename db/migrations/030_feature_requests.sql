-- 機能の要望（利用者が、分類された形で出す。返事はしない、吸い上げのための仕組み）。
-- ログインしていなくても出せる。いたずら対策に、接続元のハッシュで1日の回数を数え、1日たったらハッシュは消す
CREATE TABLE feature_requests (
  id          BIGSERIAL PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  category    TEXT NOT NULL,
  kind        TEXT NOT NULL,
  importance  SMALLINT NOT NULL CHECK (importance BETWEEN 1 AND 3),
  situation   TEXT NOT NULL CHECK (char_length(situation) BETWEEN 1 AND 300),
  wish        TEXT NOT NULL CHECK (char_length(wish) BETWEEN 1 AND 300),
  devices     TEXT[] NOT NULL DEFAULT '{}',
  ip_hash     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX feature_requests_created_at_idx ON feature_requests (created_at);
CREATE INDEX feature_requests_ip_idx ON feature_requests (ip_hash, created_at) WHERE ip_hash IS NOT NULL;
