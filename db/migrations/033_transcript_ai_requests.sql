-- 字幕を文に整えることを、つないだ AI のアプリに頼んだ記録（試作）。1冊に1行。
-- 字幕は何回かに分けて渡し、受け取った文は results に回ごとにためる。全部そろったら、単語帳の sentences に保存する
CREATE TABLE transcript_ai_requests (
  deck_id INTEGER PRIMARY KEY REFERENCES decks(id) ON DELETE CASCADE,
  transcript_hash TEXT NOT NULL,
  level_label TEXT NOT NULL,
  parts INTEGER NOT NULL CHECK (parts BETWEEN 1 AND 200),
  results JSONB NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at TIMESTAMPTZ
);
