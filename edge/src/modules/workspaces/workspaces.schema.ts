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
