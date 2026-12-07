/** Snake-case row shapes returned by raw D1 queries. */
export interface StoreAppRow {
  id: number;
  public_id: string;
  workspace_id: number;
  application_id: number;
  store_connection_id: number | null;
  store_type: string;
  external_app_id: string;
  country_code: string;
  store_url: string | null;
  display_name: string | null;
  icon_url: string | null;
  status: string;
  official_rating: number | null;
  official_rating_count: number | null;
  official_rating_updated_at: string | null;
  application_name?: string | null;
  application_status?: string | null;
  connection_status?: string | null;
  connection_type?: string | null;
  credential_ciphertext?: string | null;
  credential_key_version?: number | null;
}

export interface SyncConfigRow {
  id: number;
  workspace_id: number;
  store_app_id: number;
  enabled: number;
  interval_minutes: number;
  next_sync_at: string | null;
  last_started_at: string | null;
  last_synced_at: string | null;
  last_error_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  cursor: string | null;
}

export interface ReviewTaskRow {
  id: number;
  public_id: string;
  workspace_id: number;
  store_app_id: number;
  task_type: string;
  status: string;
  priority: number;
  attempts: number;
  max_attempts: number;
  scheduled_at: string;
  next_retry_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  locked_until: string | null;
  worker_request_id: string | null;
  fetched_count: number;
  inserted_count: number;
  updated_count: number;
  error_code: string | null;
  error_message: string | null;
}

export interface ExistingReviewRow {
  id: number;
  rating: number;
  title: string | null;
  content: string | null;
  developer_reply: string | null;
  developer_reply_at: string | null;
  source_created_at: string;
  source_updated_at: string | null;
}

export interface NotificationChannelRow {
  id: number;
  public_id: string;
  workspace_id: number;
  channel_type: string;
  name: string;
  config_ciphertext: string;
  config_key_version: number;
  enabled: number;
}

export interface NotificationRuleRow {
  id: number;
  public_id: string;
  workspace_id: number;
  name: string;
  event_type: string;
  min_rating: number | null;
  max_rating: number | null;
  application_ids: string | null;
  channel_ids: string | null;
  window_minutes: number | null;
  threshold_count: number | null;
  enabled: number;
}

export interface NotificationOutboxRow {
  id: number;
  public_id: string;
  workspace_id: number;
  channel_id: number;
  event_type: string;
  dedupe_key: string;
  payload: string;
  status: string;
  attempts: number;
  max_attempts: number;
  next_retry_at: string | null;
  locked_until: string | null;
  sent_at: string | null;
  error_code: string | null;
  error_message: string | null;
  channel_type?: string | null;
  channel_name?: string | null;
  channel_enabled?: number | null;
  config_ciphertext?: string | null;
  config_key_version?: number | null;
}

export interface SyncContext {
  storeApp: StoreAppRow;
  config: SyncConfigRow;
}

export interface SyncResult {
  taskId: number | null;
  status: 'succeeded' | 'failed' | 'retry' | 'skipped' | 'not_claimed';
  fetched: number;
  inserted: number;
  updated: number;
  pages: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface NotificationResult {
  claimed: boolean;
  outboxId: number | null;
  status?: 'sent' | 'pending' | 'failed';
  errorCode?: string;
  errorMessage?: string;
}
