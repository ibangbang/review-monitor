import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { MemberRole } from './workspace-member.rules';

export class CreateWorkspaceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
}

export class UpdateWorkspaceDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;
}

export class InviteMemberDto {
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @IsIn(['admin', 'member'])
  role!: Exclude<MemberRole, 'owner'>;
}

export class UpdateMemberRoleDto {
  @IsIn(['owner', 'admin', 'member'])
  role!: MemberRole;
}
