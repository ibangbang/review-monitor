import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { requireSecret } from '../../config/env';
import {
  applications,
  notificationChannels,
  notificationOutbox,
  notificationRules,
  type NotificationChannelRow,
  type NotificationRuleRow,
} from '../../db/schema';
import { CredentialCrypto } from '../../lib/crypto';
import { DomainError } from '../../lib/errors';
import { type AppContext, type Page } from '../../lib/http';
import { newPublicId } from '../../lib/ids';
import { nowIso } from '../../lib/time';
import { assertSafeUrl, sendNotification } from './notification-sender';
import type {
  ChannelQuery,
  CreateChannelInput,
  CreateRuleInput,
  HistoryQuery,
  RuleQuery,
  UpdateChannelInput,
  UpdateRuleInput,
} from './notifications.schema';

const TELEGRAM_TOKEN_PATTERN = /^\d{6,}:[A-Za-z0-9_-]{30,}$/;
const TELEGRAM_CHAT_PATTERN = /^(-?\d{1,20}|@[A-Za-z0-9_]{5,})$/;

const CHANNEL_NOT_FOUND = ['NOTIFICATION_CHANNEL_NOT_FOUND', 'Notification channel not found'] as const;
const RULE_NOT_FOUND = ['NOTIFICATION_RULE_NOT_FOUND', 'Notification rule not found'] as const;

export interface PublicChannel {
  id: string;
  channelType: string;
  name: string;
  enabled: boolean;
  lastTestedAt: string | null;
  configPreview: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

async function getCrypto(c: AppContext): Promise<CredentialCrypto> {
  const keyVersion = Number(c.env.CREDENTIAL_KEY_VERSION ?? 1);
  return CredentialCrypto.create(
    requireSecret(c.env, 'CREDENTIAL_ENCRYPTION_KEY'),
    Number.isFinite(keyVersion) && keyVersion > 0 ? keyVersion : 1,
  );
}

function parseIds(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed.map((value) => Number(value)).filter((value) => Number.isInteger(value));
  } catch {
    return null;
  }
}

async function totalFor(c: AppContext, table: typeof notificationChannels | typeof notificationRules | typeof notificationOutbox, where: SQL | undefined): Promise<number> {
  const rows = await c
    .get('db')
    .select({ value: sql<number>`count(*)` })
    .from(table)
    .where(where);
  return Number(rows[0]?.value ?? 0);
}

async function findChannel(c: AppContext, workspaceId: number, publicId: string): Promise<NotificationChannelRow> {
  const [channel] = await c
    .get('db')
    .select()
    .from(notificationChannels)
    .where(
      and(
        eq(notificationChannels.workspaceId, workspaceId),
        eq(notificationChannels.publicId, publicId),
      ),
    )
    .limit(1);
  if (!channel) throw DomainError.notFound(CHANNEL_NOT_FOUND[0], CHANNEL_NOT_FOUND[1]);
  return channel;
}

async function findRule(c: AppContext, workspaceId: number, publicId: string): Promise<NotificationRuleRow> {
  const [rule] = await c
    .get('db')
    .select()
    .from(notificationRules)
    .where(and(eq(notificationRules.workspaceId, workspaceId), eq(notificationRules.publicId, publicId)))
    .limit(1);
  if (!rule) throw DomainError.notFound(RULE_NOT_FOUND[0], RULE_NOT_FOUND[1]);
  return rule;
}

async function decryptConfig(c: AppContext, channel: NotificationChannelRow): Promise<Record<string, unknown>> {
  try {
    const crypto = await getCrypto(c);
    const plaintext = await crypto.decrypt(channel.configCiphertext);
    return JSON.parse(plaintext) as Record<string, unknown>;
  } catch {
    throw DomainError.unprocessable(
      'CHANNEL_CONFIG_UNREADABLE',
      'Channel configuration could not be decrypted',
    );
  }
}

async function validateConfig(type: string, config: Record<string, unknown>): Promise<void> {
  if (type === 'telegram') {
    const botToken = config.botToken;
    const chatId = config.chatId;
    if (typeof botToken !== 'string' || !TELEGRAM_TOKEN_PATTERN.test(botToken)) {
      throw DomainError.badRequest('INVALID_TELEGRAM_TOKEN', 'botToken is not a valid Telegram bot token');
    }
    if (typeof chatId !== 'string' || !TELEGRAM_CHAT_PATTERN.test(chatId)) {
      throw DomainError.badRequest('INVALID_TELEGRAM_CHAT_ID', 'chatId must be a numeric id or @channel');
    }
    return;
  }
  if (type === 'feishu') {
    if (typeof config.url !== 'string' || !config.url.trim()) {
      throw DomainError.badRequest('INVALID_FEISHU_URL', '飞书机器人 Webhook 地址不能为空');
    }
    try {
      await assertSafeUrl(config.url);
    } catch (error) {
      throw DomainError.badRequest(
        'INVALID_FEISHU_URL',
        error instanceof Error ? error.message : 'Invalid webhook URL',
      );
    }
    if (config.secret !== undefined && (typeof config.secret !== 'string' || config.secret.length > 256)) {
      throw DomainError.badRequest('INVALID_FEISHU_SECRET', '签名密钥必须是不超过 256 字符的字符串');
    }
    return;
  }
  if (type === 'webhook') {
    if (typeof config.url !== 'string') {
      throw DomainError.badRequest('INVALID_WEBHOOK_URL', 'url is required');
    }
    try {
      await assertSafeUrl(config.url);
    } catch (error) {
      throw DomainError.badRequest(
        'INVALID_WEBHOOK_URL',
        error instanceof Error ? error.message : 'Invalid webhook URL',
      );
    }
    if (config.secret !== undefined && (typeof config.secret !== 'string' || config.secret.length > 256)) {
      throw DomainError.badRequest('INVALID_WEBHOOK_SECRET', 'secret must be a string up to 256 characters');
    }
    return;
  }
  throw DomainError.badRequest('UNSUPPORTED_CHANNEL_TYPE', 'Unsupported channel type');
}

/**
 * 渠道预览只给「能不能认出是哪个群」的信息，不给完整地址：
 * Webhook / 飞书地址本身就是凭据（飞书的 hook token 可直接往群里发消息）。
 */
export function maskChannelUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const url = new URL(raw);
    const path = url.pathname.replace(/\/+$/, '');
    const tail = path.slice(-4);
    const maskedPath = path.length > 4 ? `/…${tail}` : '';
    return `${url.origin}${maskedPath}${url.search ? '?…' : ''}`;
  } catch {
    return '…';
  }
}

async function toPublicChannel(c: AppContext, channel: NotificationChannelRow): Promise<PublicChannel> {
  let preview: Record<string, unknown>;
  try {
    const crypto = await getCrypto(c);
    const config = JSON.parse(await crypto.decrypt(channel.configCiphertext)) as Record<string, unknown>;
    if (channel.channelType === 'telegram') {
      const token = typeof config.botToken === 'string' ? config.botToken : '';
      preview = { chatId: config.chatId, botTokenMasked: token ? `••••${token.slice(-4)}` : null };
    } else {
      preview = { url: maskChannelUrl(config.url), secretConfigured: Boolean(config.secret) };
    }
  } catch {
    preview = { unreadable: true };
  }
  return {
    id: channel.publicId,
    channelType: channel.channelType,
    name: channel.name,
    enabled: channel.enabled === 1,
    lastTestedAt: channel.lastTestedAt,
    configPreview: preview,
    createdAt: channel.createdAt,
    updatedAt: channel.updatedAt,
  };
}

export async function listChannels(c: AppContext, workspaceId: number, query: ChannelQuery): Promise<Page<PublicChannel>> {
  const db = c.get('db');
  const conds: SQL[] = [eq(notificationChannels.workspaceId, workspaceId)];
  if (query.channelType) conds.push(eq(notificationChannels.channelType, query.channelType));
  if (query.enabled !== undefined) conds.push(eq(notificationChannels.enabled, query.enabled ? 1 : 0));
  const where = and(...conds);
  const rows = await db
    .select()
    .from(notificationChannels)
    .where(where)
    .orderBy(desc(notificationChannels.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const total = await totalFor(c, notificationChannels, where);
  return {
    items: await Promise.all(rows.map((row) => toPublicChannel(c, row))),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

export async function createChannel(c: AppContext, workspaceId: number, dto: CreateChannelInput): Promise<PublicChannel> {
  await validateConfig(dto.channelType, dto.config);
  const crypto = await getCrypto(c);
  const now = nowIso();
  const publicId = newPublicId();
  const [channel] = await c
    .get('db')
    .insert(notificationChannels)
    .values({
      publicId,
      workspaceId,
      channelType: dto.channelType,
      name: dto.name.trim(),
      configCiphertext: await crypto.encrypt(JSON.stringify(dto.config)),
      configKeyVersion: crypto.keyVersion,
      enabled: (dto.enabled ?? true) ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!channel) throw new Error('Channel not found after insert');
  return toPublicChannel(c, channel);
}

export async function updateChannel(
  c: AppContext,
  workspaceId: number,
  publicId: string,
  dto: UpdateChannelInput,
): Promise<PublicChannel> {
  const channel = await findChannel(c, workspaceId, publicId);
  const patch: Partial<typeof notificationChannels.$inferInsert> = { updatedAt: nowIso() };
  if (dto.config !== undefined) {
    // 编辑时字段留空表示「保持不变」，显式传 null 表示删除该字段（例如清掉签名密钥）。
    const current = await decryptConfig(c, channel).catch(() => ({}) as Record<string, unknown>);
    const merged: Record<string, unknown> = { ...current };
    for (const [key, value] of Object.entries(dto.config)) {
      if (value === undefined || value === '') continue;
      if (value === null) {
        delete merged[key];
        continue;
      }
      merged[key] = value;
    }
    await validateConfig(channel.channelType, merged);
    const crypto = await getCrypto(c);
    patch.configCiphertext = await crypto.encrypt(JSON.stringify(merged));
    patch.configKeyVersion = crypto.keyVersion;
  }
  if (dto.name !== undefined) patch.name = dto.name.trim();
  if (dto.enabled !== undefined) patch.enabled = dto.enabled ? 1 : 0;
  const [updated] = await c
    .get('db')
    .update(notificationChannels)
    .set(patch)
    .where(eq(notificationChannels.id, channel.id))
    .returning();
  if (!updated) throw new Error('Channel not found after update');
  return toPublicChannel(c, updated);
}

export async function removeChannel(c: AppContext, workspaceId: number, publicId: string): Promise<void> {
  const channel = await findChannel(c, workspaceId, publicId);
  await c.get('db').delete(notificationChannels).where(eq(notificationChannels.id, channel.id));
  const rules = await c
    .get('db')
    .select()
    .from(notificationRules)
    .where(eq(notificationRules.workspaceId, workspaceId));
  for (const rule of rules) {
    const ids = parseIds(rule.channelIds);
    if (!ids?.includes(channel.id)) continue;
    const next = ids.filter((id) => id !== channel.id);
    await c
      .get('db')
      .update(notificationRules)
      .set({
        channelIds: next.length ? JSON.stringify(next) : null,
        updatedAt: nowIso(),
      })
      .where(eq(notificationRules.id, rule.id));
  }
}

export async function testChannel(c: AppContext, workspaceId: number, publicId: string) {
  const channel = await findChannel(c, workspaceId, publicId);
  const config = await decryptConfig(c, channel);
  const result = await sendNotification(c.env, channel.channelType, config, {
    type: 'test',
    title: 'ReviewMonitor 测试通知',
    message: `通知渠道「${channel.name}」配置成功。`,
    sentAt: nowIso(),
  });
  const testedAt = nowIso();
  await c
    .get('db')
    .update(notificationChannels)
    .set({ lastTestedAt: testedAt, updatedAt: testedAt })
    .where(eq(notificationChannels.id, channel.id));
  return {
    success: result.success,
    statusCode: result.statusCode ?? null,
    errorCode: result.errorCode ?? null,
    errorMessage: result.errorMessage ?? null,
    testedAt,
  };
}

interface RuleRefMaps {
  appById: Map<number, { publicId: string; name: string }>;
  channelById: Map<number, { publicId: string; name: string; channelType: string }>;
}

async function loadRuleRefs(c: AppContext, workspaceId: number): Promise<RuleRefMaps> {
  const [apps, channels] = await Promise.all([
    c
      .get('db')
      .select({ id: applications.id, publicId: applications.publicId, name: applications.name })
      .from(applications)
      .where(eq(applications.workspaceId, workspaceId)),
    c
      .get('db')
      .select({
        id: notificationChannels.id,
        publicId: notificationChannels.publicId,
        name: notificationChannels.name,
        channelType: notificationChannels.channelType,
      })
      .from(notificationChannels)
      .where(eq(notificationChannels.workspaceId, workspaceId)),
  ]);
  return {
    appById: new Map(apps.map((app) => [app.id, app])),
    channelById: new Map(channels.map((channel) => [channel.id, channel])),
  };
}

function toPublicRule(rule: NotificationRuleRow, refs: RuleRefMaps) {
  const appIds = parseIds(rule.applicationIds) ?? [];
  const channelIds = parseIds(rule.channelIds) ?? [];
  return {
    id: rule.publicId,
    name: rule.name,
    eventType: rule.eventType,
    minRating: rule.minRating,
    maxRating: rule.maxRating,
    windowMinutes: rule.windowMinutes,
    thresholdCount: rule.thresholdCount,
    enabled: rule.enabled === 1,
    applications: appIds
      .map((id) => refs.appById.get(id))
      .filter((app): app is { publicId: string; name: string } => Boolean(app))
      .map((app) => ({ id: app.publicId, name: app.name })),
    channels: channelIds
      .map((id) => refs.channelById.get(id))
      .filter((channel): channel is { publicId: string; name: string; channelType: string } => Boolean(channel))
      .map((channel) => ({ id: channel.publicId, name: channel.name, channelType: channel.channelType })),
    matchesAllApplications: appIds.length === 0,
    matchesAllChannels: channelIds.length === 0,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

export async function listRules(c: AppContext, workspaceId: number, query: RuleQuery) {
  const db = c.get('db');
  const conds: SQL[] = [eq(notificationRules.workspaceId, workspaceId)];
  if (query.eventType) conds.push(eq(notificationRules.eventType, query.eventType));
  if (query.enabled !== undefined) conds.push(eq(notificationRules.enabled, query.enabled ? 1 : 0));
  const where = and(...conds);
  const rows = await db
    .select()
    .from(notificationRules)
    .where(where)
    .orderBy(desc(notificationRules.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [total, refs] = await Promise.all([
    totalFor(c, notificationRules, where),
    loadRuleRefs(c, workspaceId),
  ]);
  return {
    items: rows.map((rule) => toPublicRule(rule, refs)),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

async function resolveRuleRefs(
  c: AppContext,
  workspaceId: number,
  applicationPublicIds?: string[] | null,
  channelPublicIds?: string[] | null,
): Promise<{ applicationIds: string | null; channelIds: string | null }> {
  let applicationIds: string | null = null;
  if (applicationPublicIds !== undefined) {
    if (!applicationPublicIds || applicationPublicIds.length === 0) {
      applicationIds = null;
    } else {
      const wanted = [...new Set(applicationPublicIds)];
      const rows = await c
        .get('db')
        .select({ id: applications.id, publicId: applications.publicId })
        .from(applications)
        .where(and(eq(applications.workspaceId, workspaceId), inArray(applications.publicId, wanted)));
      if (rows.length !== wanted.length) {
        throw DomainError.badRequest('INVALID_APPLICATION_REFERENCE', 'One or more applications were not found');
      }
      applicationIds = JSON.stringify(rows.map((row) => row.id));
    }
  }

  let channelIds: string | null = null;
  if (channelPublicIds !== undefined) {
    if (!channelPublicIds || channelPublicIds.length === 0) {
      channelIds = null;
    } else {
      const wanted = [...new Set(channelPublicIds)];
      const rows = await c
        .get('db')
        .select({ id: notificationChannels.id, publicId: notificationChannels.publicId })
        .from(notificationChannels)
        .where(
          and(
            eq(notificationChannels.workspaceId, workspaceId),
            inArray(notificationChannels.publicId, wanted),
          ),
        );
      if (rows.length !== wanted.length) {
        throw DomainError.badRequest('INVALID_CHANNEL_REFERENCE', 'One or more channels were not found');
      }
      channelIds = JSON.stringify(rows.map((row) => row.id));
    }
  }

  return { applicationIds, channelIds };
}

function assertRatingRange(min: number | null, max: number | null): void {
  if (min !== null && max !== null && min > max) {
    throw DomainError.badRequest('INVALID_RATING_RANGE', 'minRating must not exceed maxRating');
  }
}

export async function createRule(c: AppContext, workspaceId: number, dto: CreateRuleInput) {
  const refs = await resolveRuleRefs(c, workspaceId, dto.applicationIds, dto.channelIds);
  assertRatingRange(dto.minRating ?? null, dto.maxRating ?? null);
  const now = nowIso();
  const [rule] = await c
    .get('db')
    .insert(notificationRules)
    .values({
      publicId: newPublicId(),
      workspaceId,
      name: dto.name.trim(),
      eventType: dto.eventType,
      minRating: dto.minRating ?? null,
      maxRating: dto.maxRating ?? null,
      applicationIds: refs.applicationIds,
      channelIds: refs.channelIds,
      windowMinutes: dto.windowMinutes ?? null,
      thresholdCount: dto.thresholdCount ?? null,
      enabled: (dto.enabled ?? true) ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!rule) throw new Error('Rule not found after insert');
  return toPublicRule(rule, await loadRuleRefs(c, workspaceId));
}

export async function updateRule(c: AppContext, workspaceId: number, publicId: string, dto: UpdateRuleInput) {
  const rule = await findRule(c, workspaceId, publicId);
  const patch: Partial<typeof notificationRules.$inferInsert> = { updatedAt: nowIso() };
  if (dto.applicationIds !== undefined || dto.channelIds !== undefined) {
    const refs = await resolveRuleRefs(c, workspaceId, dto.applicationIds, dto.channelIds);
    if (dto.applicationIds !== undefined) patch.applicationIds = refs.applicationIds;
    if (dto.channelIds !== undefined) patch.channelIds = refs.channelIds;
  }
  if (dto.name !== undefined) patch.name = dto.name.trim();
  if (dto.eventType !== undefined) patch.eventType = dto.eventType;
  if (dto.minRating !== undefined) patch.minRating = dto.minRating;
  if (dto.maxRating !== undefined) patch.maxRating = dto.maxRating;
  if (dto.windowMinutes !== undefined) patch.windowMinutes = dto.windowMinutes;
  if (dto.thresholdCount !== undefined) patch.thresholdCount = dto.thresholdCount;
  if (dto.enabled !== undefined) patch.enabled = dto.enabled ? 1 : 0;
  assertRatingRange(
    patch.minRating !== undefined ? patch.minRating : rule.minRating,
    patch.maxRating !== undefined ? patch.maxRating : rule.maxRating,
  );
  const [updated] = await c
    .get('db')
    .update(notificationRules)
    .set(patch)
    .where(eq(notificationRules.id, rule.id))
    .returning();
  if (!updated) throw new Error('Rule not found after update');
  return toPublicRule(updated, await loadRuleRefs(c, workspaceId));
}

export async function removeRule(c: AppContext, workspaceId: number, publicId: string): Promise<void> {
  const rule = await findRule(c, workspaceId, publicId);
  await c.get('db').delete(notificationRules).where(eq(notificationRules.id, rule.id));
}

export async function clearHistory(c: AppContext, workspaceId: number): Promise<{ deleted: number }> {
  const result = (await c
    .get('db')
    .delete(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.workspaceId, workspaceId),
        inArray(notificationOutbox.status, ['sent', 'failed', 'cancelled']),
      ),
    )
    .run()) as { meta?: { changes?: number } } | undefined;
  return { deleted: Number(result?.meta?.changes ?? 0) };
}

export async function history(c: AppContext, workspaceId: number, query: HistoryQuery) {
  const db = c.get('db');
  const conds: SQL[] = [eq(notificationOutbox.workspaceId, workspaceId)];
  if (query.status) conds.push(eq(notificationOutbox.status, query.status));
  if (query.eventType) conds.push(eq(notificationOutbox.eventType, query.eventType));
  if (query.channelId) {
    const channel = await findChannel(c, workspaceId, query.channelId);
    conds.push(eq(notificationOutbox.channelId, channel.id));
  }
  const where = and(...conds);
  const rows = await db
    .select()
    .from(notificationOutbox)
    .where(where)
    .orderBy(desc(notificationOutbox.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const total = await totalFor(c, notificationOutbox, where);
  const channelIds = [...new Set(rows.map((row) => row.channelId))];
  const channels = channelIds.length
    ? await db
        .select()
        .from(notificationChannels)
        .where(inArray(notificationChannels.id, channelIds))
    : [];
  const channelById = new Map(channels.map((channel) => [channel.id, channel]));
  return {
    items: rows.map((row) => {
      const channel = channelById.get(row.channelId);
      return {
        id: row.publicId,
        eventType: row.eventType,
        status: row.status,
        attempts: row.attempts,
        maxAttempts: row.maxAttempts,
        nextRetryAt: row.nextRetryAt,
        sentAt: row.sentAt,
        errorCode: row.errorCode,
        errorMessage: row.errorMessage,
        payload: row.payload,
        channel: channel
          ? {
              id: channel.publicId,
              name: channel.name,
              channelType: channel.channelType,
              enabled: channel.enabled === 1,
            }
          : null,
        createdAt: row.createdAt,
      };
    }),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}
