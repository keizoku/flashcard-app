-- API の鍵で、記憶テストの結果（覚えている / 覚えていない）を書けるか。
-- 前からの鍵は「読むだけ」のまま（false）。書ける鍵は、作るときに本人が選ぶ
ALTER TABLE api_keys ADD COLUMN can_write BOOLEAN NOT NULL DEFAULT false;
