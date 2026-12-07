import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { STORE_TYPES } from '../stores/stores.dto';
import type { StoreType } from '../../database/entities/store.entities';
import { REVIEW_STATUSES } from '../reviews/reviews.dto';
import {
} from '../notifications/notifications.dto';
import type { ReviewTaskStatus } from '../../database/entities/review.entities';
import type { UserStatus } from '../../database/entities/user.entities';
import type { WorkspaceStatus } from '../../database/entities/workspace.entities';

const TASK_STATUSES: ReviewTaskStatus[] = ['pending', 'running', 'succeeded', 'failed', 'cancelled'];
const USER_STATUSES: UserStatus[] = ['active', 'disabled', 'pending'];
const WORKSPACE_STATUSES: WorkspaceStatus[] = ['active', 'suspended', 'deleted'];

export class AdminLoginDto {
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  password!: string;
}

export class AdminKeywordQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  keyword?: string;
}

export class AdminResetPasswordDto {
  @IsString()
  @MinLength(12)
  @MaxLength(64)
  password!: string;
}

export class AdminUserQueryDto extends AdminKeywordQueryDto {
  @IsOptional()
  @IsIn(USER_STATUSES)
  status?: UserStatus;
}

export class AdminWorkspaceQueryDto extends AdminKeywordQueryDto {
  @IsOptional()
  @IsIn(WORKSPACE_STATUSES)
  status?: WorkspaceStatus;
}

export class AdminApplicationQueryDto extends AdminKeywordQueryDto {
  @IsOptional()
  @IsIn(STORE_TYPES)
  storeType?: StoreType;
}

export class AdminRangeQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([7, 30, 90])
  days?: 7 | 30 | 90;
}

export class AdminTaskQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: ReviewTaskStatus;

  @IsOptional()
  @IsString()
  @MaxLength(26)
  workspaceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(26)
  storeAppId?: string;
}

export class AdminAuditLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['admin', 'user', 'system'])
  actorType?: 'admin' | 'user' | 'system';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  action?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  resourceType?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
