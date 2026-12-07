import { z } from 'zod';

export const CHANNEL_TYPES = ['telegram', 'webhook', 'feishu'] as const;
export const EVENT_TYPES = [
  'review.created',
  'review.updated',
  'sync.failed',
  'auth.invalid',
  'review.spike',
  'review.digest',
] as const;
export const OUTBOX_STATUSES = ['pending', 'running', 'sent', 'failed', 'cancelled'] as const;

export type ChannelType = (typeof CHANNEL_TYPES)[number];
export type NotificationEventType = (typeof EVENT_TYPES)[number];
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);

/** Query strings arrive as text; accept the truthy/falsy forms the web client sends. */
const queryBoolean = z
  .union([
    z.literal('true').transform(() => true),
    z.literal('1').transform(() => true),
    z.literal('false').transform(() => false),
    z.literal('0').transform(() => false),
  ])
  .optional();

const config = z.record(z.string(), z.unknown());

export const channelQuerySchema = z
  .object({
    channelType: z.enum(CHANNEL_TYPES).optional(),
    enabled: queryBoolean,
    page,
    pageSize,
  })
  .strict();

export const createChannelSchema = z
  .object({
    channelType: z.enum(CHANNEL_TYPES),
    name: z.string().trim().min(1).max(120),
    config,
    enabled: z.boolean().optional(),
  })
  .strict();

export const updateChannelSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    config: config.optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export const ruleQuerySchema = z
  .object({
    eventType: z.enum(EVENT_TYPES).optional(),
    enabled: queryBoolean,
    page,
    pageSize,
  })
  .strict();

const rating = z.number().int().min(1).max(5);
/** 告警窗口（分钟）：spike 是检测窗口，digest 是统计窗口。 */
const windowMinutes = z.number().int().min(5).max(10_080).nullable();
const thresholdCount = z.number().int().min(1).max(1_000).nullable();

export const createRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    eventType: z.enum(EVENT_TYPES),
    minRating: rating.nullable().optional(),
    maxRating: rating.nullable().optional(),
    applicationIds: z.array(z.string()).nullable().optional(),
    channelIds: z.array(z.string()).nullable().optional(),
    windowMinutes: windowMinutes.optional(),
    thresholdCount: thresholdCount.optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export const updateRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    eventType: z.enum(EVENT_TYPES).optional(),
    minRating: rating.nullable().optional(),
    maxRating: rating.nullable().optional(),
    applicationIds: z.array(z.string()).nullable().optional(),
    channelIds: z.array(z.string()).nullable().optional(),
    windowMinutes: windowMinutes.optional(),
    thresholdCount: thresholdCount.optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export const historyQuerySchema = z
  .object({
    status: z.enum(OUTBOX_STATUSES).optional(),
    eventType: z.enum(EVENT_TYPES).optional(),
    channelId: z.string().max(26).optional(),
    page,
    pageSize,
  })
  .strict();

export type ChannelQuery = z.infer<typeof channelQuerySchema>;
export type CreateChannelInput = z.infer<typeof createChannelSchema>;
export type UpdateChannelInput = z.infer<typeof updateChannelSchema>;
export type RuleQuery = z.infer<typeof ruleQuerySchema>;
export type CreateRuleInput = z.infer<typeof createRuleSchema>;
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
