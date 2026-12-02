-- カードの解説を「AI に頼む」（試作）。頼んだカードを1枚1行で覚えておき、
-- AI のアプリ（MCP）が取りに来て、解説を保存したら done_at を入れる。もう一度頼むと、同じ行を使い直す
CREATE TABLE card_ai_requests (
  card_id      INTEGER PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at      TIMESTAMPTZ
);
CREATE INDEX card_ai_requests_pending_idx ON card_ai_requests (requested_at, card_id) WHERE done_at IS NULL;
