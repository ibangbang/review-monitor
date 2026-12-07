import { z } from 'zod';
import { STORE_TYPES } from '../stores/stores.constants';
import { paginationShape } from '../stores/stores.schema';

export const applicationQuerySchema = z
  .object({
    status: z.enum(['active', 'archived']).optional(),
    keyword: z.string().max(120).optional(),
    ...paginationShape,
  })
  .strict();

export const createApplicationSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    iconUrl: z.string().max(500).optional(),
    bundleId: z.string().max(255).optional(),
    packageName: z.string().max(255).optional(),
    description: z.string().max(2000).optional(),
  })
  .strict();

export const updateApplicationSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    iconUrl: z.string().max(500).nullable().optional(),
    bundleId: z.string().max(255).nullable().optional(),
    packageName: z.string().max(255).nullable().optional(),
    description: z.string().max(2000).nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict();

export const storeAppQuerySchema = z
  .object({
    storeType: z.enum(STORE_TYPES).optional(),
    status: z.enum(['active', 'paused', 'disabled']).optional(),
    ...paginationShape,
  })
  .strict();

export const storeAppListQuerySchema = z
  .object({
    applicationId: z.string().max(26).optional(),
    storeType: z.enum(STORE_TYPES).optional(),
    status: z.enum(['active', 'paused', 'disabled']).optional(),
    keyword: z.string().max(120).optional(),
    ...paginationShape,
  })
  .strict();

export const createApplicationStoreSchema = z
  .object({
    storeType: z.enum(STORE_TYPES),
    externalAppId: z.string().max(255).optional(),
    displayName: z.string().max(255).optional(),
    storeUrl: z.string().max(500).optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .strict();

export const updateApplicationStoreSchema = z
  .object({
    externalAppId: z.string().max(255).optional(),
    displayName: z.string().max(255).nullable().optional(),
    storeUrl: z.string().max(500).nullable().optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .strict();

export const createStoreAppSchema = z
  .object({
    storeType: z.enum(STORE_TYPES),
    externalAppId: z.string().trim().min(1).max(255).optional(),
    countryCode: z.string().max(2).optional(),
    storeConnectionId: z.string().max(26).nullable().optional(),
    storeUrl: z.string().max(500).optional(),
    displayName: z.string().max(255).optional(),
    iconUrl: z.string().max(500).optional(),
    enabled: z.boolean().optional(),
    intervalMinutes: z.number().int().min(5).max(1440).optional(),
  })
  .strict();

export const updateStoreAppSchema = z
  .object({
    externalAppId: z.string().trim().min(1).max(255).optional(),
    countryCode: z.string().max(2).optional(),
    storeUrl: z.string().max(500).nullable().optional(),
    displayName: z.string().max(255).nullable().optional(),
    iconUrl: z.string().max(500).nullable().optional(),
    status: z.enum(['active', 'paused', 'disabled']).optional(),
    enabled: z.boolean().optional(),
    intervalMinutes: z.number().int().min(5).max(1440).optional(),
  })
  .strict();

export type ApplicationQuery = z.infer<typeof applicationQuerySchema>;
export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;
export type UpdateApplicationInput = z.infer<typeof updateApplicationSchema>;
export type StoreAppQuery = z.infer<typeof storeAppQuerySchema>;
export type StoreAppListQuery = z.infer<typeof storeAppListQuerySchema>;
export type CreateApplicationStoreInput = z.infer<typeof createApplicationStoreSchema>;
export type UpdateApplicationStoreInput = z.infer<typeof updateApplicationStoreSchema>;
export type CreateStoreAppInput = z.infer<typeof createStoreAppSchema>;
export type UpdateStoreAppInput = z.infer<typeof updateStoreAppSchema>;

export const syncTaskQuerySchema = z
  .object({
    status: z.enum(['pending', 'running', 'succeeded', 'failed', 'cancelled']).optional(),
    storeType: z.enum(STORE_TYPES).optional(),
    applicationId: z.string().max(26).optional(),
    days: z.coerce.number().int().min(1).max(90).optional(),
    ...paginationShape,
  })
  .strict();

export type SyncTaskQuery = z.infer<typeof syncTaskQuerySchema>;
