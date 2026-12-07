import { describe, expect, it } from 'vitest';
import { DomainException } from '../../common/errors/domain.exception';
import {
  assertRemovalAllowed,
  assertRoleChangeAllowed,
  canManageMembers,
} from './workspace-member.rules';

function codeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof DomainException ? error.code : `unexpected:${String(error)}`;
  }
}

describe('workspace member rules', () => {
  it('lets owners and admins manage members', () => {
    expect(canManageMembers('owner')).toBe(true);
    expect(canManageMembers('admin')).toBe(true);
    expect(canManageMembers('member')).toBe(false);
  });

  it('allows changing another member role', () => {
    expect(
      codeOf(() =>
        assertRoleChangeAllowed({
          actorId: '1',
          targetId: '2',
          targetRole: 'member',
          nextRole: 'admin',
          ownerCount: 1,
        }),
      ),
    ).toBeNull();
  });

  it('forbids changing your own role', () => {
    expect(
      codeOf(() =>
        assertRoleChangeAllowed({
          actorId: '1',
          targetId: '1',
          targetRole: 'owner',
          nextRole: 'admin',
          ownerCount: 2,
        }),
      ),
    ).toBe('CANNOT_CHANGE_OWN_ROLE');
  });

  it('forbids demoting the last owner', () => {
    expect(
      codeOf(() =>
        assertRoleChangeAllowed({
          actorId: '2',
          targetId: '1',
          targetRole: 'owner',
          nextRole: 'member',
          ownerCount: 1,
        }),
      ),
    ).toBe('CANNOT_REMOVE_OWNER');
  });

  it('allows demoting an owner when another owner remains', () => {
    expect(
      codeOf(() =>
        assertRoleChangeAllowed({
          actorId: '1',
          targetId: '2',
          targetRole: 'owner',
          nextRole: 'member',
          ownerCount: 2,
        }),
      ),
    ).toBeNull();
  });

  it('forbids removing yourself', () => {
    expect(
      codeOf(() =>
        assertRemovalAllowed({
          actorId: '1',
          targetId: '1',
          targetRole: 'admin',
          ownerCount: 1,
        }),
      ),
    ).toBe('CANNOT_REMOVE_SELF');
  });

  it('forbids removing the last owner', () => {
    expect(
      codeOf(() =>
        assertRemovalAllowed({
          actorId: '2',
          targetId: '1',
          targetRole: 'owner',
          ownerCount: 1,
        }),
      ),
    ).toBe('CANNOT_REMOVE_OWNER');
  });

  it('allows removing a regular member', () => {
    expect(
      codeOf(() =>
        assertRemovalAllowed({
          actorId: '1',
          targetId: '2',
          targetRole: 'member',
          ownerCount: 1,
        }),
      ),
    ).toBeNull();
  });
});
