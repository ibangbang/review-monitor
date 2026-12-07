-- ReviewMonitor D1 schema (SQLite dialect).
-- Timestamps are ISO-8601 UTC strings (TEXT) so ordering compares lexicographically.
-- Booleans are INTEGER 0/1. JSON columns are TEXT.

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  email_verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  replaced_by_token_hash TEXT,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_user_sessions_user_id ON user_sessions (user_id);

CREATE TABLE workspaces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  owner_user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_workspaces_owner_user_id ON workspaces (owner_user_id);

CREATE TABLE workspace_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  status TEXT NOT NULL DEFAULT 'active',
  joined_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_workspace_members_workspace_user ON workspace_members (workspace_id, user_id);
CREATE INDEX idx_workspace_members_user_id ON workspace_members (user_id);

CREATE TABLE admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE admin_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_admin_sessions_admin_user_id ON admin_sessions (admin_user_id);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id INTEGER,
  actor_user_id INTEGER,
  actor_type TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  before_summary TEXT,
  after_summary TEXT,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_logs_actor_created ON audit_logs (actor_type, created_at);
CREATE INDEX idx_audit_logs_resource_created ON audit_logs (resource_type, resource_id, created_at);

CREATE TABLE store_connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  store_type TEXT NOT NULL,
  name TEXT NOT NULL,
  credential_ciphertext TEXT NOT NULL,
  credential_key_version INTEGER NOT NULL DEFAULT 1,
  credential_fingerprint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  last_validated_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_store_connections_workspace_store_status ON store_connections (workspace_id, store_type, status);

CREATE TABLE applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  icon_url TEXT,
  bundle_id TEXT,
  package_name TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_applications_workspace_status ON applications (workspace_id, status);

CREATE TABLE application_stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  store_type TEXT NOT NULL,
  external_app_id TEXT NOT NULL DEFAULT '',
  display_name TEXT,
  store_url TEXT,
  icon_url TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_application_stores_app_store ON application_stores (application_id, store_type);
CREATE INDEX idx_application_stores_workspace_store ON application_stores (workspace_id, store_type);

CREATE TABLE store_apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  store_connection_id INTEGER,
  store_type TEXT NOT NULL,
  external_app_id TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'US',
  store_url TEXT,
  display_name TEXT,
  icon_url TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  official_rating REAL,
  official_rating_count INTEGER,
  official_rating_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_store_apps_connection_ext ON store_apps (store_type, store_connection_id, external_app_id, country_code);
CREATE UNIQUE INDEX uk_store_apps_app_store ON store_apps (application_id, store_type);
CREATE INDEX idx_store_apps_workspace_application ON store_apps (workspace_id, application_id);
CREATE INDEX idx_store_apps_workspace_store ON store_apps (workspace_id, store_type);

CREATE TABLE store_sync_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL,
  store_app_id INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  interval_minutes INTEGER NOT NULL DEFAULT 15,
  next_sync_at TEXT,
  last_started_at TEXT,
  last_synced_at TEXT,
  last_error_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  "cursor" TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_store_sync_configs_store_app ON store_sync_configs (store_app_id);
CREATE INDEX idx_store_sync_configs_enabled_next ON store_sync_configs (enabled, next_sync_at);
CREATE INDEX idx_store_sync_configs_workspace_enabled ON store_sync_configs (workspace_id, enabled);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  store_app_id INTEGER NOT NULL,
  store_type TEXT NOT NULL,
  external_review_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  title TEXT,
  content TEXT,
  author_name TEXT,
  country_code TEXT,
  language_code TEXT,
  app_version TEXT,
  device TEXT,
  os_version TEXT,
  source_created_at TEXT NOT NULL,
  source_updated_at TEXT,
  developer_reply TEXT,
  developer_reply_at TEXT,
  internal_status TEXT NOT NULL DEFAULT 'unprocessed',
  raw_data TEXT,
  first_seen_at TEXT NOT NULL,
  last_synced_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_reviews_app_store_ext ON reviews (application_id, store_type, external_review_id);
CREATE UNIQUE INDEX uk_reviews_store_app_ext ON reviews (store_app_id, external_review_id);
CREATE INDEX idx_reviews_workspace_created ON reviews (workspace_id, source_created_at);
CREATE INDEX idx_reviews_workspace_status_created ON reviews (workspace_id, internal_status, source_created_at);
CREATE INDEX idx_reviews_workspace_rating_created ON reviews (workspace_id, rating, source_created_at);
CREATE INDEX idx_reviews_workspace_app_created ON reviews (workspace_id, application_id, source_created_at);
CREATE INDEX idx_reviews_store_app_created ON reviews (store_app_id, source_created_at);

CREATE TABLE review_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  review_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  old_values TEXT,
  new_values TEXT,
  source TEXT NOT NULL DEFAULT 'worker',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_review_events_workspace_review_created ON review_events (workspace_id, review_id, created_at);

CREATE TABLE review_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  review_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_review_notes_workspace_review_created ON review_notes (workspace_id, review_id, created_at);

CREATE TABLE review_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  store_app_id INTEGER NOT NULL,
  task_type TEXT NOT NULL DEFAULT 'sync_reviews',
  status TEXT NOT NULL DEFAULT 'pending',
  priority INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  scheduled_at TEXT NOT NULL,
  next_retry_at TEXT,
  started_at TEXT,
  finished_at TEXT,
  locked_until TEXT,
  worker_request_id TEXT,
  fetched_count INTEGER NOT NULL DEFAULT 0,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_review_tasks_status_scheduled ON review_tasks (status, scheduled_at);
CREATE INDEX idx_review_tasks_status_retry ON review_tasks (status, next_retry_at);
CREATE INDEX idx_review_tasks_status_locked ON review_tasks (status, locked_until);
CREATE INDEX idx_review_tasks_workspace_created ON review_tasks (workspace_id, created_at);
CREATE INDEX idx_review_tasks_store_app_created ON review_tasks (store_app_id, created_at);

CREATE TABLE review_task_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  attempt_no INTEGER NOT NULL,
  function_request_id TEXT,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  duration_ms INTEGER,
  fetched_count INTEGER NOT NULL DEFAULT 0,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_review_task_attempts_task_attempt ON review_task_attempts (task_id, attempt_no);

CREATE TABLE notification_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  channel_type TEXT NOT NULL,
  name TEXT NOT NULL,
  config_ciphertext TEXT NOT NULL,
  config_key_version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_tested_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_notification_channels_workspace_type ON notification_channels (workspace_id, channel_type);

CREATE TABLE notification_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'review.created',
  min_rating INTEGER,
  max_rating INTEGER,
  application_ids TEXT,
  channel_ids TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_notification_rules_workspace_enabled ON notification_rules (workspace_id, enabled);

CREATE TABLE notification_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_retry_at TEXT,
  locked_until TEXT,
  sent_at TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_notification_outbox_dedupe ON notification_outbox (workspace_id, dedupe_key, channel_id);
CREATE INDEX idx_notification_outbox_status_retry ON notification_outbox (status, next_retry_at);
CREATE INDEX idx_notification_outbox_status_locked ON notification_outbox (status, locked_until);

CREATE TABLE notification_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  outbox_id INTEGER NOT NULL,
  attempt_no INTEGER NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  duration_ms INTEGER,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uk_notification_attempts_outbox_attempt ON notification_attempts (outbox_id, attempt_no);
