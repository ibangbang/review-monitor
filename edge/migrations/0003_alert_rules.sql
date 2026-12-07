-- 告警与摘要规则参数：差评激增（review.spike）用 window_minutes/threshold_count
-- 判断「最近 N 分钟内低星评论是否达到 M 条」；每日摘要（review.digest）用
-- window_minutes 作为统计窗口（默认 1440 分钟）。
ALTER TABLE notification_rules ADD COLUMN window_minutes INTEGER;
ALTER TABLE notification_rules ADD COLUMN threshold_count INTEGER;
