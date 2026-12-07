-- 评论分析：情感与主题标签（由 edge/src/analysis 的本地/模型分析器写入）。
-- sentiment: positive|neutral|negative；topics 是 JSON 数组（见 REVIEW_TOPICS）；
-- analysis_version 记录产出结果的算法版本，换算法后可批量重跑；
-- analyzed_at 为 NULL 表示还没分析，Worker 每轮会挑一批补齐。

ALTER TABLE reviews ADD COLUMN sentiment TEXT;
ALTER TABLE reviews ADD COLUMN sentiment_score REAL;
ALTER TABLE reviews ADD COLUMN topics TEXT;
ALTER TABLE reviews ADD COLUMN analysis_version TEXT;
ALTER TABLE reviews ADD COLUMN analyzed_at TEXT;

CREATE INDEX idx_reviews_workspace_sentiment ON reviews (workspace_id, sentiment, source_created_at);
CREATE INDEX idx_reviews_pending_analysis ON reviews (analyzed_at);
