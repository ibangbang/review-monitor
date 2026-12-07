-- Raw upstream request/response trace for a sync attempt (shown in the sync history detail).
ALTER TABLE review_task_attempts ADD COLUMN debug TEXT;
