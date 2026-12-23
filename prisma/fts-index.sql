-- Full-text search index untuk MessageLog (/aiapp: pencarian instan tanpa LLM).
-- Ekspresi sama persis dengan yang dipakai query di lib/group-summary-service.ts
-- (to_tsvector('simple', ...) agar stabil lintas konfigurasi bahasa).
CREATE INDEX IF NOT EXISTS idx_messagelog_fts
  ON "MessageLog" USING GIN (to_tsvector('simple', content));

CREATE INDEX IF NOT EXISTS idx_messagelog_fts_vision
  ON "MessageLog" USING GIN (to_tsvector('simple', coalesce("aiVisionNote", '')));
