import type { Env } from '../config/env';
import { CredentialCrypto } from '../lib/crypto';
import { isoPlusSeconds, nowIso } from '../lib/time';
import { loadWorkerConfig, type WorkerConfig } from './config';
import { all, one, parseJson, run } from './db';
import { clampErrorMessage, toWorkerError, WorkerError } from './errors';
import { nextRetryIso } from './retry';
import { workerLog } from './logger';
import {
  sendNotification,
  type ChannelConfig,
  type NotificationField,
  type NotificationPayload,
} from './sender';
import type { NotificationOutboxRow, NotificationResult } from './types';

interface RawPayload {
  eventType?: string;
  title?: string;
  message?: string;
  url?: string | null;
  fields?: unknown;
  rating?: number;
  ratingStars?: string;
  storeLabel?: string;
  authorName?: string | null;
  countryCode?: string | null;
  reviewTitle?: string | null;
}

/** Builds the render payload from the outbox JSON and appends convenience fields. */
export function buildPayload(raw: string): NotificationPayload {
  const parsed = parseJson<RawPayload>(raw, {});
  const fields: NotificationField[] = [];
  if (Array.isArray(parsed.fields)) {
    for (const field of parsed.fields) {
      if (
        field &&
        typeof field === 'object' &&
        typeof (field as NotificationField).label === 'string'
      ) {
        const value = (field as NotificationField).value;
        fields.push({
          label: (field as NotificationField).label,
          value: typeof value === 'string' ? value : String(value ?? ''),
        });
      }
    }
  }
  const append = (label: string, value: string | null | undefined): void => {
    if (value === null || value === undefined || value === '') return;
    if (fields.some((field) => field.label === label)) return;
    fields.push({ label, value });
  };
  append('评分', parsed.ratingStars ?? (parsed.rating ? `${parsed.rating} 星` : null));
  append('市场', parsed.storeLabel);
  append('用户', parsed.authorName);
  append('地区', parsed.countryCode);
  append('标题', parsed.reviewTitle);

  const fallbackTitle =
    parsed.rating !== undefined ? `${parsed.rating} 星评价` : '新评价通知';
  return {
    eventType: parsed.eventType ?? 'review.created',
    title: parsed.title ?? fallbackTitle,
    message: parsed.message ?? '',
    url: parsed.url ?? null,
    fields,
  };
}

export class NotificationService {
  private readonly config: WorkerConfig;

  constructor(
    private readonly env: Env,
    config?: WorkerConfig,
  ) {
    this.config = config ?? loadWorkerConfig(env);
  }

  private get db(): D1Database {
    return this.env.DB;
  }

  async claim(outboxId: number): Promise<NotificationOutboxRow | null> {
    const now = nowIso();
    const lockedUntil = isoPlusSeconds(this.config.lockSeconds);
    const changes = await run(
      this.db,
      `UPDATE notification_outbox
          SET status = 'running', attempts = attempts + 1, locked_until = ?,
              error_code = NULL, error_message = NULL, updated_at = ?
        WHERE id = ?
          AND (
            (status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= ?))
            OR (status = 'running' AND locked_until IS NOT NULL AND locked_until <= ?)
          )`,
      [lockedUntil, now, outboxId, now, now],
    );
    if (changes !== 1) return null;
    return one<NotificationOutboxRow>(
      this.db,
      `SELECT o.*, c.channel_type, c.name AS channel_name, c.enabled AS channel_enabled,
              c.config_ciphertext, c.config_key_version
         FROM notification_outbox o
         LEFT JOIN notification_channels c ON c.id = o.channel_id
        WHERE o.id = ?
        LIMIT 1`,
      [outboxId],
    );
  }

  private async startAttempt(outbox: NotificationOutboxRow): Promise<void> {
    const now = nowIso();
    await run(
      this.db,
      `INSERT OR IGNORE INTO notification_attempts
         (outbox_id, attempt_no, status, started_at, created_at)
       VALUES (?, ?, 'running', ?, ?)`,
      [outbox.id, Math.max(1, outbox.attempts), now, now],
    );
  }

  private async decryptChannelConfig(outbox: NotificationOutboxRow): Promise<ChannelConfig> {
    if (!outbox.config_ciphertext) {
      throw WorkerError.permanent('NOTIFICATION_CHANNEL_MISSING', '通知渠道不存在或已删除');
    }
    try {
      const crypto = await CredentialCrypto.create(
        this.env.CREDENTIAL_ENCRYPTION_KEY,
        outbox.config_key_version ?? 1,
      );
      const plaintext = await crypto.decrypt(outbox.config_ciphertext);
      const parsed = JSON.parse(plaintext) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('channel config is not an object');
      }
      return parsed as ChannelConfig;
    } catch (error) {
      if (error instanceof WorkerError) throw error;
      throw WorkerError.permanent(
        'NOTIFICATION_CHANNEL_INVALID',
        `通知渠道配置解密失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async run(outboxId: number): Promise<NotificationResult> {
    const outbox = await this.claim(outboxId);
    if (!outbox) {
      return { claimed: false, outboxId: null };
    }
    await this.startAttempt(outbox);
    const startedAt = Date.now();

    try {
      if (!outbox.channel_type || !outbox.config_ciphertext) {
        throw WorkerError.permanent('NOTIFICATION_CHANNEL_MISSING', '通知渠道不存在或已删除');
      }
      if (outbox.channel_enabled === 0) {
        throw WorkerError.permanent('NOTIFICATION_CHANNEL_DISABLED', '通知渠道已停用');
      }
      const channelConfig = await this.decryptChannelConfig(outbox);
      const payload = buildPayload(outbox.payload);
      await sendNotification(this.env, this.config, outbox.channel_type, channelConfig, payload);

      const now = nowIso();
      await run(
        this.db,
        `UPDATE notification_outbox
            SET status = 'sent', sent_at = ?, locked_until = NULL, next_retry_at = NULL,
                error_code = NULL, error_message = NULL, updated_at = ?
          WHERE id = ?`,
        [now, now, outbox.id],
      );
      await run(
        this.db,
        `UPDATE notification_attempts
            SET status = 'succeeded', finished_at = ?, duration_ms = ?
          WHERE outbox_id = ? AND attempt_no = ?`,
        [now, Date.now() - startedAt, outbox.id, outbox.attempts],
      );
      return { claimed: true, outboxId: outbox.id, status: 'sent' };
    } catch (error) {
      const workerError = toWorkerError(error, 'NOTIFICATION_SEND_FAILED');
      const retryable = workerError.retryable && outbox.attempts < outbox.max_attempts;
      const now = nowIso();
      const nextRetryAt = retryable
        ? nextRetryIso(outbox.attempts, this.config.retryBaseSeconds, this.config.retryMaxSeconds)
        : null;
      await run(
        this.db,
        `UPDATE notification_outbox
            SET status = ?, next_retry_at = ?, locked_until = NULL,
                error_code = ?, error_message = ?, updated_at = ?
          WHERE id = ?`,
        [
          retryable ? 'pending' : 'failed',
          nextRetryAt,
          workerError.code,
          clampErrorMessage(workerError.message),
          now,
          outbox.id,
        ],
      );
      await run(
        this.db,
        `UPDATE notification_attempts
            SET status = 'failed', finished_at = ?, duration_ms = ?,
                error_code = ?, error_message = ?
          WHERE outbox_id = ? AND attempt_no = ?`,
        [
          now,
          Date.now() - startedAt,
          workerError.code,
          clampErrorMessage(workerError.message),
          outbox.id,
          outbox.attempts,
        ],
      );
      workerLog.warn('notification delivery failed', {
        outboxId: outbox.id,
        channelType: outbox.channel_type,
        code: workerError.code,
        retryable,
      });
      return {
        claimed: true,
        outboxId: outbox.id,
        status: retryable ? 'pending' : 'failed',
        errorCode: workerError.code,
        errorMessage: workerError.message,
      };
    }
  }

  async retry(outboxId: number): Promise<number> {
    const now = nowIso();
    return run(
      this.db,
      `UPDATE notification_outbox
          SET status = 'pending', attempts = 0, next_retry_at = NULL, locked_until = NULL,
              error_code = NULL, error_message = NULL, updated_at = ?
        WHERE id = ? AND status = 'failed'`,
      [now, outboxId],
    );
  }

  /** Debug helper used by the scheduled tick summary. */
  async pendingCount(): Promise<number> {
    const rows = await all<{ total: number }>(
      this.db,
      "SELECT COUNT(*) AS total FROM notification_outbox WHERE status = 'pending'",
      [],
    );
    return rows[0]?.total ?? 0;
  }
}
