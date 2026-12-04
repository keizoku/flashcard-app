-- 単語帳ごとに、1日に新しく出す（まだ学習していない）カードの上限。NULL は上限なし
ALTER TABLE settings ADD COLUMN new_per_day INTEGER DEFAULT 20 CHECK (new_per_day IS NULL OR new_per_day BETWEEN 1 AND 1000);
