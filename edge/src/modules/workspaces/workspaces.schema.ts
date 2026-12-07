import { z } from 'zod';

export const createWorkspaceSchema = z
  .object({ name: z.string().trim().min(1).max(120) })
  .strict();

export const updateWorkspaceSchema = z
  .object({ name: z.string().trim().min(1).max(120) })
  .strict();

export const inviteMemberSchema = z
  .object({
    email: z.email().max(255),
    role: z.enum(['admin', 'member']),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({ role: z.enum(['owner', 'admin', 'member']) })
  .strict();

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const AI_MODES = ['disabled', 'platform', 'byok'] as const;

export const updateAiSettingsSchema = z
  .object({
    mode: z.enum(AI_MODES).optional(),
    provider: z.string().trim().max(40).nullable().optional(),
    model: z.string().trim().max(80).nullable().optional(),
    /** 传 null 清空已保存的密钥；传字符串则覆盖。 */
    apiKey: z.string().trim().min(8).max(500).nullable().optional(),
  })
  .strict();

export type UpdateAiSettingsInput = z.infer<typeof updateAiSettingsSchema>;
