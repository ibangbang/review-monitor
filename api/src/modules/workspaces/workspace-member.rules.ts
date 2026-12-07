import { DomainException } from '../../common/errors/domain.exception';

export type MemberRole = 'owner' | 'admin' | 'member';

export function canManageMembers(role: string): boolean {
  return role === 'owner' || role === 'admin';
}

export function assertRoleChangeAllowed(input: {
  actorId: string;
  targetId: string;
  targetRole: MemberRole;
  nextRole: MemberRole;
  ownerCount: number;
}): void {
  if (input.actorId === input.targetId && input.targetRole !== input.nextRole) {
    throw DomainException.unprocessable(
      'CANNOT_CHANGE_OWN_ROLE',
      '不能修改自己的角色，请让其他拥有者操作',
    );
  }
  if (input.targetRole === 'owner' && input.nextRole !== 'owner' && input.ownerCount <= 1) {
    throw DomainException.unprocessable('CANNOT_REMOVE_OWNER', '工作区至少需要保留一位拥有者');
  }
}

export function assertRemovalAllowed(input: {
  actorId: string;
  targetId: string;
  targetRole: MemberRole;
  ownerCount: number;
}): void {
  if (input.actorId === input.targetId) {
    throw DomainException.unprocessable('CANNOT_REMOVE_SELF', '不能移除自己');
  }
  if (input.targetRole === 'owner' && input.ownerCount <= 1) {
    throw DomainException.unprocessable('CANNOT_REMOVE_OWNER', '工作区至少需要保留一位拥有者');
  }
}
