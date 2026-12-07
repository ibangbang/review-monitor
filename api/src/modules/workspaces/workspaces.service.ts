import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { DomainException } from '../../common/errors/domain.exception';
import type { AuthUser } from '../../common/types/request.types';
import { newPublicId } from '../../common/utils/id';
import {
  User,
  Workspace,
  WorkspaceMember,
} from '../../database/entities';
import { CreateWorkspaceDto, InviteMemberDto, UpdateWorkspaceDto } from './workspaces.dto';
import {
  assertRemovalAllowed,
  assertRoleChangeAllowed,
  canManageMembers,
  type MemberRole,
} from './workspace-member.rules';

type MemberActor = { userId: string; role: string };

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Workspace) private readonly workspaces: Repository<Workspace>,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async listForUser(user: AuthUser) {
    const memberships = await this.members.find({
      where: { userId: user.id, status: 'active' },
      order: { joinedAt: 'ASC' },
    });
    const workspaceIds = memberships.map((membership) => membership.workspaceId);
    const rows = workspaceIds.length
      ? await this.workspaces.find({ where: { id: In(workspaceIds), status: 'active' } })
      : [];
    const byId = new Map(rows.map((workspace) => [workspace.id, workspace]));
    return memberships
      .map((membership) => {
        const workspace = byId.get(membership.workspaceId);
        if (!workspace) return null;
        return {
          publicId: workspace.publicId,
          name: workspace.name,
          role: membership.role,
          joinedAt: membership.joinedAt,
          createdAt: workspace.createdAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }

  async create(user: AuthUser, dto: CreateWorkspaceDto) {
    return this.dataSource.transaction(async (manager) => {
      const workspace = manager.create(Workspace, {
        publicId: newPublicId(),
        name: dto.name.trim(),
        ownerUserId: user.id,
        status: 'active',
      });
      await manager.save(workspace);
      await manager.save(
        manager.create(WorkspaceMember, {
          workspaceId: workspace.id,
          userId: user.id,
          role: 'owner',
          status: 'active',
          joinedAt: new Date(),
        }),
      );
      return {
        publicId: workspace.publicId,
        name: workspace.name,
        role: 'owner' as const,
        joinedAt: new Date(),
        createdAt: workspace.createdAt,
      };
    });
  }

  async detail(workspaceId: string, role: string) {
    const workspace = await this.workspaces.findOne({ where: { id: workspaceId } });
    if (!workspace) {
      throw DomainException.notFound('WORKSPACE_NOT_FOUND', 'Workspace not found');
    }
    const memberCount = await this.members.count({
      where: { workspaceId, status: 'active' },
    });
    return {
      publicId: workspace.publicId,
      name: workspace.name,
      role,
      memberCount,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
    };
  }

  async update(workspaceId: string, dto: UpdateWorkspaceDto) {
    const workspace = await this.workspaces.findOne({ where: { id: workspaceId } });
    if (!workspace) {
      throw DomainException.notFound('WORKSPACE_NOT_FOUND', 'Workspace not found');
    }
    if (dto.name !== undefined) workspace.name = dto.name.trim();
    await this.workspaces.save(workspace);
    return {
      publicId: workspace.publicId,
      name: workspace.name,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
    };
  }

  async listMembers(workspaceId: string) {
    const members = await this.members.find({
      where: { workspaceId, status: 'active' },
      order: { joinedAt: 'ASC' },
    });
    const userIds = members.map((member) => member.userId);
    const users = userIds.length ? await this.users.find({ where: { id: In(userIds) } }) : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    return members.map((member) => {
      const user = byId.get(member.userId);
      return {
        userPublicId: user?.publicId ?? null,
        email: user?.email ?? null,
        displayName: user?.displayName ?? null,
        role: member.role,
        joinedAt: member.joinedAt,
      };
    });
  }

  async inviteMember(workspaceId: string, actor: MemberActor, dto: InviteMemberDto) {
    if (!canManageMembers(actor.role)) {
      throw DomainException.forbidden('WORKSPACE_ROLE_REQUIRED', '只有拥有者或管理员可以邀请成员');
    }
    const email = dto.email.trim().toLowerCase();
    const user = await this.users.findOne({ where: { email } });
    if (!user || user.status !== 'active') {
      throw DomainException.notFound('USER_NOT_FOUND', '该邮箱尚未注册 ReviewMonitor');
    }

    const existing = await this.members.findOne({ where: { workspaceId, userId: user.id } });
    if (existing?.status === 'active') {
      throw DomainException.conflict('MEMBER_ALREADY_EXISTS', '该用户已经是工作区成员');
    }

    const member = existing ?? this.members.create({ workspaceId, userId: user.id });
    member.role = dto.role;
    member.status = 'active';
    member.joinedAt = new Date();
    await this.members.save(member);

    return {
      userPublicId: user.publicId,
      email: user.email,
      displayName: user.displayName,
      role: member.role,
      joinedAt: member.joinedAt,
    };
  }

  async updateMemberRole(
    workspaceId: string,
    actor: MemberActor,
    userPublicId: string,
    role: MemberRole,
  ) {
    if (!canManageMembers(actor.role)) {
      throw DomainException.forbidden('WORKSPACE_ROLE_REQUIRED', '只有拥有者或管理员可以修改角色');
    }
    const { user, member } = await this.requireMember(workspaceId, userPublicId);
    if ((role === 'owner' || member.role === 'owner') && actor.role !== 'owner') {
      throw DomainException.forbidden('OWNER_ROLE_REQUIRED', '只有拥有者可以授予或移除拥有者角色');
    }
    const ownerCount = await this.countOwners(workspaceId);
    assertRoleChangeAllowed({
      actorId: actor.userId,
      targetId: user.id,
      targetRole: member.role,
      nextRole: role,
      ownerCount,
    });
    member.role = role;
    await this.members.save(member);
    return {
      userPublicId: user.publicId,
      email: user.email,
      displayName: user.displayName,
      role: member.role,
      joinedAt: member.joinedAt,
    };
  }

  async removeMember(workspaceId: string, actor: MemberActor, userPublicId: string) {
    if (!canManageMembers(actor.role)) {
      throw DomainException.forbidden('WORKSPACE_ROLE_REQUIRED', '只有拥有者或管理员可以移除成员');
    }
    const { user, member } = await this.requireMember(workspaceId, userPublicId);
    if (member.role === 'owner' && actor.role !== 'owner') {
      throw DomainException.forbidden('OWNER_ROLE_REQUIRED', '只有拥有者可以移除拥有者');
    }
    const ownerCount = await this.countOwners(workspaceId);
    assertRemovalAllowed({
      actorId: actor.userId,
      targetId: user.id,
      targetRole: member.role,
      ownerCount,
    });
    member.status = 'disabled';
    await this.members.save(member);
    return { userPublicId: user.publicId, removed: true };
  }

  private async requireMember(workspaceId: string, userPublicId: string) {
    const user = await this.users.findOne({ where: { publicId: userPublicId } });
    if (!user) {
      throw DomainException.notFound('USER_NOT_FOUND', '用户不存在');
    }
    const member = await this.members.findOne({
      where: { workspaceId, userId: user.id, status: 'active' },
    });
    if (!member) {
      throw DomainException.notFound('MEMBER_NOT_FOUND', '该用户不是工作区成员');
    }
    return { user, member };
  }

  private countOwners(workspaceId: string) {
    return this.members.count({ where: { workspaceId, role: 'owner', status: 'active' } });
  }
}
