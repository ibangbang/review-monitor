import { z } from 'zod';

/** Mirrors class-validator's `@IsDateString()`: any value Date can parse. */
const isoDateString = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a valid ISO 8601 date string');

export const analyticsRangeQuerySchema = z
  .object({
    applicationId: z.string().max(26).optional(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
  })
  .strict();

export type AnalyticsRangeQuery = z.infer<typeof analyticsRangeQuerySchema>;

export const trendQuerySchema = z
  .object({
    applicationId: z.string().max(26).optional(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
    granularity: z.enum(['day', 'week']).optional(),
  })
  .strict();

export type TrendQuery = z.infer<typeof trendQuerySchema>;

export const syncHealthQuerySchema = z
  .object({
    applicationId: z.string().max(26).optional(),
  })
  .strict();

export type SyncHealthQuery = z.infer<typeof syncHealthQuerySchema>;
