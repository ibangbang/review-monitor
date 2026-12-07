-- 工作区级 AI 配置入口：当前只存设置，不带任何外部模型调用。
CREATE TABLE IF NOT EXISTS workspace_ai_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'disabled',
  provider TEXT,
  model TEXT,
  api_key_ciphertext TEXT,
  api_key_key_version INTEGER NOT NULL DEFAULT 1,
  updated_by_user_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_workspace_ai_settings_workspace
  ON workspace_ai_settings (workspace_id);
