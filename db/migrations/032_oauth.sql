-- AI のアプリ（Claude）と、API の鍵なしでつなぐ（OAuth）。コードとトークンは、sha256 だけを保存する

-- つなぎに来るアプリの情報（client_id の URL から読んだものの控え）
CREATE TABLE oauth_clients (
  client_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirect_uris TEXT[] NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 利用者が許可した接続。消すと、その接続のトークンも消えて使えなくなる
CREATE TABLE oauth_connections (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  resource TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  rate_window TIMESTAMPTZ,
  rate_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX oauth_connections_user_idx ON oauth_connections (user_id);

-- 許可したときに渡す、一度だけ使えるコード（connection_id は、使ってできた接続）
CREATE TABLE oauth_codes (
  code_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  resource TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  connection_id INTEGER REFERENCES oauth_connections(id) ON DELETE SET NULL
);

-- access: 窓口を呼ぶトークン / refresh: 新しいトークンをもらうためのトークン（使うたびに替える）
CREATE TABLE oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  connection_id INTEGER NOT NULL REFERENCES oauth_connections(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX oauth_tokens_connection_idx ON oauth_tokens (connection_id);
