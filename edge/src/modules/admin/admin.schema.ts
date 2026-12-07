import { z } from 'zod';

export const STORE_TYPES = ['apple', 'google', 'huawei', 'xiaomi', 'oppo', 'vivo', 'mock'] as const;
export const USER_STATUSES = ['active', 'disabled', 'pending'] as const;
export const WORKSPACE_STATUSES = ['active', 'suspended', 'deleted'] as const;
export const TASK_STATUSES = ['pending', 'running', 'succeeded', 'failed', 'cancelled'] as const;

export const STORE_LABELS: Record<(typeof STORE_TYPES)[number], string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: 'AppGallery',
  xiaomi: 'Xiaomi GetApps',
  oppo: 'OPPO App Market',
  vivo: 'vivo App Store',
  mock: 'Demo Store (mock)',
};

const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);
const keyword = z.string().max(200).optional();

export const adminLoginSchema = z
  .object({
    email: z.string().email().max(255),
    password: z.string().min(1).max(255),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    password: z.string().min(12).max(64),
  })
  .strict();

export const userQuerySchema = z
  .object({
    keyword,
    status: z.enum(USER_STATUSES).optional(),
    page,
    pageSize,
  })
  .strict();

export const workspaceQuerySchema = z
  .object({
    keyword,
    status: z.enum(WORKSPACE_STATUSES).optional(),
    page,
    pageSize,
  })
  .strict();

export const applicationQuerySchema = z
  .object({
    keyword,
    storeType: z.enum(STORE_TYPES).optional(),
    page,
    pageSize,
  })
  .strict();

const daysSchema = z.coerce
  .number()
  .refine((value) => value === 7 || value === 30 || value === 90, {
    message: 'days must be 7, 30 or 90',
  })
  .optional();

export const rangeQuerySchema = z
  .object({
    days: daysSchema,
  })
  .strict();

export const taskQuerySchema = z
  .object({
    status: z.enum(TASK_STATUSES).optional(),
    workspaceId: z.string().max(26).optional(),
    storeAppId: z.string().max(26).optional(),
    page,
    pageSize,
  })
  .strict();

const isoDate = z
  .string()
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'Invalid ISO date' });

export const auditLogQuerySchema = z
  .object({
    actorType: z.enum(['admin', 'user', 'system']).optional(),
    action: z.string().max(120).optional(),
    resourceType: z.string().max(60).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    page,
    pageSize,
  })
  .strict();

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type UserQuery = z.infer<typeof userQuerySchema>;
export type WorkspaceQuery = z.infer<typeof workspaceQuerySchema>;
export type ApplicationQuery = z.infer<typeof applicationQuerySchema>;
export type RangeQuery = z.infer<typeof rangeQuerySchema>;
export type TaskQuery = z.infer<typeof taskQuerySchema>;
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
