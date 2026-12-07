import { z } from 'zod';

export const registerSchema = z
  .object({
    email: z.email().max(255),
    password: z.string().min(8).max(128),
    displayName: z.string().trim().min(1).max(120),
    workspaceName: z.string().trim().max(120).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.email().max(255),
    password: z.string().min(1).max(128),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
