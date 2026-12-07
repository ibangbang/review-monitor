import { z } from 'zod';
import { STORE_TYPES } from './stores.constants';

export const paginationShape = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export const storeConnectionQuerySchema = z
  .object({
    storeType: z.enum(STORE_TYPES).optional(),
    status: z.enum(['active', 'invalid', 'disabled']).optional(),
    ...paginationShape,
  })
  .strict();

export const createStoreConnectionSchema = z
  .object({
    storeType: z.enum(STORE_TYPES),
    name: z.string().trim().max(120).optional(),
    credentials: z.record(z.string(), z.unknown()),
  })
  .strict();

export const updateStoreConnectionSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    credentials: z.record(z.string(), z.unknown()).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export type StoreConnectionQuery = z.infer<typeof storeConnectionQuerySchema>;
export type CreateStoreConnectionInput = z.infer<typeof createStoreConnectionSchema>;
export type UpdateStoreConnectionInput = z.infer<typeof updateStoreConnectionSchema>;
