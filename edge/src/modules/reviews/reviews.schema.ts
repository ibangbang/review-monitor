import { z } from 'zod';
import { REVIEW_TOPICS, SENTIMENTS } from '../../analysis/types';

export const STORE_TYPES = [
  'apple',
  'google',
  'huawei',
  'xiaomi',
  'oppo',
  'vivo',
  'mock',
] as const;
export type StoreType = (typeof STORE_TYPES)[number];

export const REVIEW_STATUSES = ['unprocessed', 'processing', 'resolved', 'ignored'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REVIEW_SORTS = [
  'newest',
  'oldest',
  'rating_desc',
  'rating_asc',
  'updated',
] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

/** Mirrors class-validator's `@IsDateString()`: any value Date can parse. */
const isoDateString = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a valid ISO 8601 date string');

export const reviewListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    applicationId: z.string().max(26).optional(),
    storeType: z.enum(STORE_TYPES).optional(),
    rating: z.coerce.number().int().min(1).max(5).optional(),
    status: z.enum(REVIEW_STATUSES).optional(),
    country: z.string().max(2).optional(),
    appVersion: z.string().max(64).optional(),
    sentiment: z.enum(SENTIMENTS).optional(),
    topic: z.enum(REVIEW_TOPICS).optional(),
    keyword: z.string().max(200).optional(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
    sort: z.enum(REVIEW_SORTS).optional(),
  })
  .strict();

export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;

export const updateReviewStatusSchema = z
  .object({ status: z.enum(REVIEW_STATUSES) })
  .strict();

export type UpdateReviewStatusInput = z.infer<typeof updateReviewStatusSchema>;

export const createReviewNoteSchema = z
  .object({ content: z.string().min(1).max(2000) })
  .strict();

export type CreateReviewNoteInput = z.infer<typeof createReviewNoteSchema>;

export const replyReviewSchema = z
  .object({ body: z.string().min(1).max(5000) })
  .strict();

export type ReplyReviewInput = z.infer<typeof replyReviewSchema>;

export const bulkUpdateStatusSchema = z
  .object({
    ids: z.array(z.string().min(1).max(26)).min(1).max(200),
    status: z.enum(REVIEW_STATUSES),
  })
  .strict();

export type BulkUpdateStatusInput = z.infer<typeof bulkUpdateStatusSchema>;
