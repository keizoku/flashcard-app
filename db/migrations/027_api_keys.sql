-- API の鍵。AI のアプリ（MCP のクライアント）から、自分の単語帳・カードを読むときに使う（/api/mcp）。
-- 鍵そのものは保存せず、sha256 だけを保存する（鍵は作ったときに一度だけ画面に出す）
CREATE TABLE api_keys (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  key_hash     TEXT NOT NULL,
  key_prefix   TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX api_keys_hash_idx ON api_keys (key_hash);
CREATE INDEX api_keys_user_idx ON api_keys (user_id);

-- 呼び出しの回数（鍵ごと・1分ごと）。使いすぎを止めるため。古いものは呼ばれたときに消す
CREATE TABLE api_rate (
  key_id       INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  window_start TIMESTAMPTZ NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key_id, window_start)
);
