import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { hash } from 'bcryptjs';
import { In, IsNull, Repository } from 'typeorm';
import { paginated } from '../../common/dto/pagination.dto';
import { DomainException } from '../../common/errors/domain.exception';
import {
  AdminUser,
  Application,
  AuditLog,
  NotificationChannel,
  NotificationOutbox,
  Review,
  ReviewTask,
  ReviewTaskAttempt,
  StoreApp,
  StoreConnection,
  StoreSyncConfig,
  User,
  UserSession,
  Workspace,
  WorkspaceMember,
} from '../../database/entities';
import { STORE_LABELS } from '../stores/adapters/store-adapter.types';
import {
  AdminApplicationQueryDto,
  AdminAuditLogQueryDto,
  AdminRangeQueryDto,
  AdminResetPasswordDto,
  AdminTaskQueryDto,
  AdminUserQueryDto,
  AdminWorkspaceQueryDto,
} from './admin.dto';

export interface AdminAuditMeta {
  adminUserId: string;
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(UserSession) private readonly sessions: Repository<UserSession>,
    @InjectRepository(Workspace) private readonly workspaces: Repository<Workspace>,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    @InjectRepository(StoreApp) private readonly storeApps: Repository<StoreApp>,
    @InjectRepository(StoreConnection) private readonly connections: Repository<StoreConnection>,
    @InjectRepository(StoreSyncConfig) private readonly syncConfigs: Repository<StoreSyncConfig>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(ReviewTask) private readonly tasks: Repository<ReviewTask>,
    @InjectRepository(ReviewTaskAttempt)
    private readonly taskAttempts: Repository<ReviewTaskAttempt>,
    @InjectRepository(NotificationChannel)
    private readonly channels: Repository<NotificationChannel>,
    @InjectRepository(NotificationOutbox) private readonly outbox: Repository<NotificationOutbox>,
    @InjectRepository(AuditLog) private readonly auditLogs: Repository<AuditLog>,
    @InjectDataSource() private readonly dataSource: import('typeorm').DataSource,
  ) {}

  async overview() {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [row] = await this.dataSource.query<Array<Record<string, string | null>>>(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users,
         (SELECT COUNT(*) FROM users WHERE status = 'active') AS activeUsers,
         (SELECT COUNT(*) FROM workspaces WHERE status = 'active') AS workspaces,
         (SELECT COUNT(*) FROM applications WHERE status = 'active') AS applications,
         (SELECT COUNT(*) FROM store_apps WHERE status = 'active') AS storeApps,
         (SELECT COUNT(*) FROM reviews) AS reviews,
         (SELECT COUNT(*) FROM reviews WHERE first_seen_at >= ?) AS reviews24h,
         (SELECT COUNT(*) FROM review_tasks WHERE status = 'pending') AS pendingTasks,
         (SELECT COUNT(*) FROM review_tasks WHERE status = 'running') AS runningTasks,
         (SELECT COUNT(*) FROM review_tasks WHERE status = 'failed' AND updated_at >= ?) AS failedTasks24h,
         (SELECT COUNT(*) FROM notification_outbox WHERE status = 'pending') AS pendingNotifications,
         (SELECT COUNT(*) FROM notification_outbox WHERE status = 'failed' AND updated_at >= ?) AS failedNotifications24h,
         (SELECT COUNT(*) FROM store_connections WHERE status = 'invalid') AS invalidConnections,
         (SELECT MAX(last_synced_at) FROM store_sync_configs) AS lastSyncedAt`,
      [since24h, since24h, since24h],
    );
    return {
      asOf: new Date(),
      totals: {
        users: Number(row?.users ?? 0),
        activeUsers: Number(row?.activeUsers ?? 0),
        workspaces: Number(row?.workspaces ?? 0),
        applications: Number(row?.applications ?? 0),
        storeApps: Number(row?.storeApps ?? 0),
        reviews: Number(row?.reviews ?? 0),
        reviews24h: Number(row?.reviews24h ?? 0),
        pendingTasks: Number(row?.pendingTasks ?? 0),
        runningTasks: Number(row?.runningTasks ?? 0),
        failedTasks24h: Number(row?.failedTasks24h ?? 0),
        pendingNotifications: Number(row?.pendingNotifications ?? 0),
        failedNotifications24h: Number(row?.failedNotifications24h ?? 0),
        invalidConnections: Number(row?.invalidConnections ?? 0),
        lastSyncedAt: row?.lastSyncedAt ?? null,
      },
    };
  }

  async listUsers(query: AdminUserQueryDto) {
    const qb = this.users.createQueryBuilder('u');
    if (query.status) qb.andWhere('u.status = :status', { status: query.status });
    if (query.keyword) {
      qb.andWhere('(u.email LIKE :keyword OR u.display_name LIKE :keyword)', {
        keyword: `%${query.keyword.trim()}%`,
      });
    }
    qb.orderBy('u.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const ids = rows.map((row) => row.id);
    const memberships = ids.length
      ? await this.members
          .createQueryBuilder('m')
          .select('m.user_id', 'userId')
          .addSelect('COUNT(*)', 'count')
          .where('m.user_id IN (:...ids)', { ids })
          .andWhere('m.status = :status', { status: 'active' })
          .groupBy('m.user_id')
          .getRawMany<{ userId: string; count: string }>()
      : [];
    const membershipMap = new Map(memberships.map((row) => [String(row.userId), Number(row.count)]));
    return paginated(
      rows.map((user) => ({
        id: user.publicId,
        email: user.email,
        displayName: user.displayName,
        status: user.status,
        workspaceCount: membershipMap.get(user.id) ?? 0,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      })),
      total,
      query.page,
      query.pageSize,
    );
  }

  async resetUserPassword(publicId: string, dto: AdminResetPasswordDto, audit: AdminAuditMeta) {
    const user = await this.users.findOne({ where: { publicId } });
    if (!user) {
      throw DomainException.notFound('USER_NOT_FOUND', 'User not found');
    }
    user.passwordHash = await hash(dto.password, 12);
    await this.users.save(user);
    const revoked = await this.sessions.update(
      { userId: user.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    await this.recordAudit(audit, 'user.reset_password', 'user', user.publicId, null, {
      sessionsRevoked: revoked.affected ?? 0,
    });
    return { userPublicId: user.publicId, resetAt: new Date() };
  }

  async listWorkspaces(query: AdminWorkspaceQueryDto) {
    const qb = this.workspaces.createQueryBuilder('w');
    if (query.status) qb.andWhere('w.status = :status', { status: query.status });
    if (query.keyword) qb.andWhere('w.name LIKE :keyword', { keyword: `%${query.keyword.trim()}%` });
    qb.orderBy('w.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const ids = rows.map((row) => row.id);
    const ownerIds = [...new Set(rows.map((row) => row.ownerUserId))];
    const [owners, appCounts, reviewCounts, memberCounts] = await Promise.all([
      ownerIds.length ? this.users.find({ where: { id: In(ownerIds) } }) : [],
      ids.length
        ? this.dataSource.query<
            Array<{ workspaceId: string; count: string }>
          >(`SELECT workspace_id AS workspaceId, COUNT(*) AS count FROM applications WHERE workspace_id IN (?) GROUP BY workspace_id`, [ids])
        : [],
      ids.length
        ? this.dataSource.query<Array<{ workspaceId: string; count: string }>>(
            `SELECT workspace_id AS workspaceId, COUNT(*) AS count FROM reviews WHERE workspace_id IN (?) GROUP BY workspace_id`,
            [ids],
          )
        : [],
      ids.length
        ? this.dataSource.query<Array<{ workspaceId: string; count: string }>>(
            `SELECT workspace_id AS workspaceId, COUNT(*) AS count FROM workspace_members WHERE workspace_id IN (?) AND status = 'active' GROUP BY workspace_id`,
            [ids],
          )
        : [],
    ]);
    const ownerById = new Map(owners.map((owner) => [owner.id, owner]));
    const appMap = new Map(appCounts.map((row) => [String(row.workspaceId), Number(row.count)]));
    const reviewMap = new Map(reviewCounts.map((row) => [String(row.workspaceId), Number(row.count)]));
    const memberMap = new Map(memberCounts.map((row) => [String(row.workspaceId), Number(row.count)]));
    return paginated(
      rows.map((workspace) => {
        const owner = ownerById.get(workspace.ownerUserId);
        return {
          id: workspace.publicId,
          name: workspace.name,
          status: workspace.status,
          owner: owner ? { id: owner.publicId, email: owner.email, displayName: owner.displayName } : null,
          applicationCount: appMap.get(workspace.id) ?? 0,
          reviewCount: reviewMap.get(workspace.id) ?? 0,
          memberCount: memberMap.get(workspace.id) ?? 0,
          createdAt: workspace.createdAt,
          updatedAt: workspace.updatedAt,
        };
      }),
      total,
      query.page,
      query.pageSize,
    );
  }

  async listApplications(query: AdminApplicationQueryDto) {
    const qb = this.applications.createQueryBuilder('a');
    if (query.keyword) {
      qb.andWhere(
        '(a.name LIKE :keyword OR a.bundle_id LIKE :keyword OR a.package_name LIKE :keyword)',
        { keyword: `%${query.keyword.trim()}%` },
      );
    }
    if (query.storeType) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM store_apps sa WHERE sa.application_id = a.id AND sa.store_type = :storeType)',
        { storeType: query.storeType },
      );
    }
    qb.orderBy('a.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const ids = rows.map((row) => row.id);
    const workspaceIds = [...new Set(rows.map((row) => row.workspaceId))];
    const [workspaces, storeApps, reviewCounts] = await Promise.all([
      workspaceIds.length ? this.workspaces.find({ where: { id: In(workspaceIds) } }) : [],
      ids.length ? this.storeApps.find({ where: { applicationId: In(ids) } }) : [],
      ids.length
        ? this.dataSource.query<Array<{ applicationId: string; count: string; avgRating: string | null }>>(
            `SELECT application_id AS applicationId, COUNT(*) AS count, AVG(rating) AS avgRating
               FROM reviews WHERE application_id IN (?) GROUP BY application_id`,
            [ids],
          )
        : [],
    ]);
    const workspaceById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
    const storeAppsByApp = new Map<string, StoreApp[]>();
    for (const storeApp of storeApps) {
      const list = storeAppsByApp.get(storeApp.applicationId) ?? [];
      list.push(storeApp);
      storeAppsByApp.set(storeApp.applicationId, list);
    }
    const reviewMap = new Map(reviewCounts.map((row) => [String(row.applicationId), row]));
    return paginated(
      rows.map((application) => {
        const workspace = workspaceById.get(application.workspaceId);
        const review = reviewMap.get(application.id);
        return {
          id: application.publicId,
          name: application.name,
          iconUrl: application.iconUrl,
          bundleId: application.bundleId,
          packageName: application.packageName,
          status: application.status,
          workspace: workspace ? { id: workspace.publicId, name: workspace.name } : null,
          storeApps: (storeAppsByApp.get(application.id) ?? []).map((storeApp) => ({
            id: storeApp.publicId,
            storeType: storeApp.storeType,
            externalAppId: storeApp.externalAppId,
            status: storeApp.status,
          })),
          reviewCount: Number(review?.count ?? 0),
          averageRating: review?.avgRating == null ? null : Number(Number(review.avgRating).toFixed(2)),
          createdAt: application.createdAt,
        };
      }),
      total,
      query.page,
      query.pageSize,
    );
  }

  async contentStats(query: AdminRangeQueryDto) {
    const days = query.days ?? 30;
    const num = (value: unknown) => Number(value ?? 0);
    const [totalRows, ratingRows, storeRows, countryRows, trendRows, statusRows, scaleRows] = await Promise.all([
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT COUNT(*) AS total, AVG(rating) AS averageRating, SUM(rating <= 2) AS lowRating FROM reviews`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT rating, COUNT(*) AS count FROM reviews GROUP BY rating ORDER BY rating DESC`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT store_type AS storeType, COUNT(*) AS reviews, SUM(rating <= 2) AS lowRating, AVG(rating) AS averageRating
         FROM reviews GROUP BY store_type`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT country_code AS countryCode, COUNT(*) AS reviews, SUM(rating <= 2) AS lowRating
         FROM reviews WHERE country_code IS NOT NULL AND country_code <> ''
         GROUP BY country_code ORDER BY reviews DESC LIMIT 8`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT DATE_FORMAT(source_created_at, '%Y-%m-%d') AS bucket, COUNT(*) AS reviews, SUM(rating <= 2) AS lowRating
         FROM reviews WHERE source_created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         GROUP BY bucket ORDER BY bucket`,
        [days],
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT internal_status AS status, COUNT(*) AS count FROM reviews GROUP BY internal_status`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT
           (SELECT COUNT(*) FROM applications) AS applications,
           (SELECT COUNT(*) FROM store_apps) AS storeApps,
           (SELECT COUNT(*) FROM workspaces WHERE status = 'active') AS workspaces,
           (SELECT COUNT(*) FROM reviews WHERE first_seen_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)) AS reviews24h`,
      ),
    ]);
    const total = num(totalRows[0]?.total);
    const lowRating = num(totalRows[0]?.lowRating);
    const scale = scaleRows[0] ?? {};
    const countByRating = new Map(ratingRows.map((row) => [num(row.rating), num(row.count)]));
    const trend = trendRows.map((row) => ({
      bucket: String(row.bucket),
      reviews: num(row.reviews),
      lowRating: num(row.lowRating),
    }));
    return {
      asOf: new Date(),
      days,
      totals: {
        reviews: total,
        lowRating,
        lowRatingRatio: total ? lowRating / total : 0,
        averageRating: Number(Number(totalRows[0]?.averageRating ?? 0).toFixed(2)),
        reviewsInRange: trend.reduce((sum, point) => sum + point.reviews, 0),
        applications: num(scale.applications),
        storeApps: num(scale.storeApps),
        workspaces: num(scale.workspaces),
        reviews24h: num(scale.reviews24h),
      },
      ratingDistribution: [5, 4, 3, 2, 1].map((rating) => {
        const count = countByRating.get(rating) ?? 0;
        return { rating, count, ratio: total ? count / total : 0 };
      }),
      byStore: storeRows.map((row) => ({
        storeType: String(row.storeType),
        label: STORE_LABELS[row.storeType as keyof typeof STORE_LABELS] ?? String(row.storeType),
        reviews: num(row.reviews),
        lowRating: num(row.lowRating),
        averageRating: Number(Number(row.averageRating ?? 0).toFixed(2)),
      })),
      byCountry: countryRows.map((row) => ({
        countryCode: String(row.countryCode),
        reviews: num(row.reviews),
        lowRating: num(row.lowRating),
      })),
      trend,
      byStatus: statusRows.map((row) => ({ status: String(row.status), count: num(row.count) })),
    };
  }

  async listTasks(query: AdminTaskQueryDto) {
    const qb = this.tasks.createQueryBuilder('t');
    if (query.status) qb.andWhere('t.status = :status', { status: query.status });
    if (query.workspaceId) {
      qb.andWhere('t.workspace_id = (SELECT id FROM workspaces WHERE public_id = :workspacePublicId)', {
        workspacePublicId: query.workspaceId,
      });
    }
    if (query.storeAppId) {
      qb.andWhere('t.store_app_id = (SELECT id FROM store_apps WHERE public_id = :storeAppPublicId)', {
        storeAppPublicId: query.storeAppId,
      });
    }
    qb.orderBy('t.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(
      await this.decorateTasks(rows),
      total,
      query.page,
      query.pageSize,
    );
  }

  async taskDetail(publicId: string) {
    const task = await this.tasks.findOne({ where: { publicId } });
    if (!task) throw DomainException.notFound('REVIEW_TASK_NOT_FOUND', 'Review task not found');
    const [decorated] = await this.decorateTasks([task]);
    const attempts = await this.taskAttempts.find({
      where: { taskId: task.id },
      order: { attemptNo: 'DESC' },
    });
    return {
      ...decorated,
      attempts: attempts.map((attempt) => ({
        attemptNo: attempt.attemptNo,
        status: attempt.status,
        startedAt: attempt.startedAt,
        finishedAt: attempt.finishedAt,
        durationMs: attempt.durationMs,
        fetchedCount: attempt.fetchedCount,
        insertedCount: attempt.insertedCount,
        updatedCount: attempt.updatedCount,
        errorCode: attempt.errorCode,
        errorMessage: attempt.errorMessage,
      })),
    };
  }

  async retryTask(publicId: string, audit: AdminAuditMeta) {
    const task = await this.tasks.findOne({ where: { publicId } });
    if (!task) throw DomainException.notFound('REVIEW_TASK_NOT_FOUND', 'Review task not found');
    if (task.status !== 'failed' && task.status !== 'cancelled') {
      throw DomainException.conflict('TASK_NOT_RETRYABLE', 'Only failed or cancelled tasks can be retried');
    }
    const before = { status: task.status, attempts: task.attempts, errorCode: task.errorCode };
    task.status = 'pending';
    task.nextRetryAt = new Date();
    task.scheduledAt = new Date();
    task.lockedUntil = null;
    task.workerRequestId = null;
    task.errorCode = null;
    task.errorMessage = null;
    task.finishedAt = null;
    if (task.attempts >= task.maxAttempts) task.maxAttempts = task.attempts + 1;
    await this.tasks.save(task);
    await this.recordAudit(audit, 'review_task.retry', 'review_task', task.publicId, before, {
      status: task.status,
    });
    return this.taskDetail(publicId);
  }

  async syncHealth() {
    const num = (value: unknown) => Number(value ?? 0);
    const [typeRows, statusRows, configRows, storeAppRows, errorRows] = await Promise.all([
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT store_type AS storeType,
                COUNT(*) AS connections,
                SUM(status = 'active') AS active,
                SUM(status = 'invalid') AS invalid
         FROM store_connections GROUP BY store_type`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT status, COUNT(*) AS count FROM store_connections GROUP BY status`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT COUNT(*) AS total,
                SUM(enabled = 1) AS enabled,
                SUM(last_synced_at IS NULL) AS neverSynced,
                SUM(last_synced_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)) AS syncedLast24h,
                SUM(last_synced_at IS NOT NULL AND last_synced_at < DATE_SUB(NOW(), INTERVAL 7 DAY)) AS staleOver7d,
                MAX(last_synced_at) AS lastSyncedAt
         FROM store_sync_configs`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT store_type AS storeType, COUNT(*) AS storeApps FROM store_apps GROUP BY store_type`,
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT error_code AS errorCode, COUNT(*) AS count, MAX(updated_at) AS lastAt
         FROM review_tasks
         WHERE status = 'failed' AND updated_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)
         GROUP BY error_code ORDER BY count DESC LIMIT 10`,
      ),
    ]);
    const appByType = new Map(storeAppRows.map((row) => [String(row.storeType), num(row.storeApps)]));
    const summary = Object.keys(STORE_LABELS).map((storeType) => {
      const row = typeRows.find((item) => String(item.storeType) === storeType);
      return {
        storeType,
        label: STORE_LABELS[storeType as keyof typeof STORE_LABELS],
        connections: num(row?.connections),
        active: num(row?.active),
        invalid: num(row?.invalid),
        storeApps: appByType.get(storeType) ?? 0,
      };
    });
    const config = configRows[0] ?? {};
    const connectionStatuses = statusRows.map((row) => ({ status: String(row.status), count: num(row.count) }));
    const connections = connectionStatuses.reduce((sum, row) => sum + row.count, 0);
    return {
      asOf: new Date(),
      connections: {
        total: connections,
        active: connectionStatuses.find((row) => row.status === 'active')?.count ?? 0,
        invalid: connectionStatuses.find((row) => row.status === 'invalid')?.count ?? 0,
        byStatus: connectionStatuses,
        byStore: summary,
      },
      syncConfigs: {
        total: num(config.total),
        enabled: num(config.enabled),
        neverSynced: num(config.neverSynced),
        syncedLast24h: num(config.syncedLast24h),
        staleOver7d: num(config.staleOver7d),
        lastSyncedAt: config.lastSyncedAt ?? null,
      },
      failedTasks24h: errorRows.reduce((sum, row) => sum + num(row.count), 0),
      topErrors: errorRows.map((row) => ({
        errorCode: String(row.errorCode ?? 'UNKNOWN'),
        count: num(row.count),
        lastAt: row.lastAt ?? null,
      })),
    };
  }

  async notificationStats(query: AdminRangeQueryDto) {
    const days = query.days ?? 7;
    const num = (value: unknown) => Number(value ?? 0);
    const [statusRows, channelRows, errorRows, failureRows] = await Promise.all([
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT status, COUNT(*) AS count FROM notification_outbox
         WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY) GROUP BY status`,
        [days],
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT nc.channel_type AS channelType, o.status AS status, COUNT(*) AS count
         FROM notification_outbox o
         JOIN notification_channels nc ON nc.id = o.channel_id
         WHERE o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         GROUP BY nc.channel_type, o.status`,
        [days],
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT error_code AS errorCode, COUNT(*) AS count, MAX(updated_at) AS lastAt
         FROM notification_outbox
         WHERE status = 'failed' AND updated_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         GROUP BY error_code ORDER BY count DESC LIMIT 10`,
        [days],
      ),
      this.dataSource.query<Array<Record<string, unknown>>>(
        `SELECT public_id AS id, status, attempts, max_attempts AS maxAttempts, error_code AS errorCode,
                next_retry_at AS nextRetryAt, created_at AS createdAt, updated_at AS updatedAt
         FROM notification_outbox WHERE status = 'failed'
         ORDER BY updated_at DESC LIMIT 20`,
      ),
    ]);
    const byStatus = statusRows.map((row) => ({ status: String(row.status), count: num(row.count) }));
    const channelMap = new Map<string, { channelType: string; total: number; sent: number; failed: number; pending: number }>();
    for (const row of channelRows) {
      const channelType = String(row.channelType);
      const entry = channelMap.get(channelType) ?? { channelType, total: 0, sent: 0, failed: 0, pending: 0 };
      const count = num(row.count);
      entry.total += count;
      if (row.status === 'sent') entry.sent += count;
      else if (row.status === 'failed') entry.failed += count;
      else entry.pending += count;
      channelMap.set(channelType, entry);
    }
    return {
      asOf: new Date(),
      days,
      totals: {
        total: byStatus.reduce((sum, row) => sum + row.count, 0),
        sent: byStatus.find((row) => row.status === 'sent')?.count ?? 0,
        failed: byStatus.find((row) => row.status === 'failed')?.count ?? 0,
        pending: byStatus.find((row) => row.status === 'pending')?.count ?? 0,
      },
      byStatus,
      byChannel: [...channelMap.values()].sort((a, b) => b.total - a.total),
      topErrors: errorRows.map((row) => ({
        errorCode: String(row.errorCode ?? 'UNKNOWN'),
        count: num(row.count),
        lastAt: row.lastAt ?? null,
      })),
      recentFailures: failureRows.map((row) => ({
        id: String(row.id),
        status: String(row.status),
        attempts: num(row.attempts),
        maxAttempts: num(row.maxAttempts),
        errorCode: String(row.errorCode ?? 'UNKNOWN'),
        nextRetryAt: row.nextRetryAt ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
    };
  }

  async retryNotification(publicId: string, audit: AdminAuditMeta) {
    const entry = await this.outbox.findOne({ where: { publicId } });
    if (!entry) {
      throw DomainException.notFound('NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
    if (entry.status !== 'failed') {
      throw DomainException.conflict('NOTIFICATION_NOT_RETRYABLE', 'Only failed notifications can be retried');
    }
    const before = { status: entry.status, attempts: entry.attempts, errorCode: entry.errorCode };
    entry.status = 'pending';
    entry.nextRetryAt = new Date();
    entry.lockedUntil = null;
    entry.errorCode = null;
    entry.errorMessage = null;
    if (entry.attempts >= entry.maxAttempts) entry.maxAttempts = entry.attempts + 1;
    await this.outbox.save(entry);
    await this.recordAudit(audit, 'notification.retry', 'notification', entry.publicId, before, {
      status: entry.status,
    });
    return { id: entry.publicId, status: entry.status, nextRetryAt: entry.nextRetryAt };
  }

  async systemHealth() {
    const started = Date.now();
    let databaseOk = true;
    let databaseLatencyMs = 0;
    try {
      await this.dataSource.query('SELECT 1');
      databaseLatencyMs = Date.now() - started;
    } catch {
      databaseOk = false;
    }
    const [row] = await this.dataSource.query<Array<Record<string, string | null>>>(
      `SELECT
         (SELECT COUNT(*) FROM review_tasks WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= NOW())) AS pendingTasks,
         (SELECT COUNT(*) FROM review_tasks WHERE status = 'running' AND locked_until < NOW()) AS stuckTasks,
         (SELECT COUNT(*) FROM review_tasks WHERE status = 'failed' AND updated_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)) AS failedTasks24h,
         (SELECT COUNT(*) FROM notification_outbox WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= NOW())) AS pendingNotifications,
         (SELECT COUNT(*) FROM notification_outbox WHERE status = 'failed' AND updated_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)) AS failedNotifications24h,
         (SELECT MAX(last_synced_at) FROM store_sync_configs) AS lastSyncedAt,
         (SELECT COUNT(*) FROM store_sync_configs WHERE enabled = 1) AS enabledSyncs`,
    );
    const memory = process.memoryUsage();
    return {
      asOf: new Date(),
      database: { ok: databaseOk, latencyMs: databaseLatencyMs },
      queue: {
        pendingTasks: Number(row?.pendingTasks ?? 0),
        stuckTasks: Number(row?.stuckTasks ?? 0),
        failedTasks24h: Number(row?.failedTasks24h ?? 0),
      },
      notifications: {
        pending: Number(row?.pendingNotifications ?? 0),
        failed24h: Number(row?.failedNotifications24h ?? 0),
      },
      sync: {
        lastSyncedAt: row?.lastSyncedAt ?? null,
        enabledConfigs: Number(row?.enabledSyncs ?? 0),
      },
      process: {
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssMb: Math.round(memory.rss / 1024 / 1024),
        nodeVersion: process.version,
      },
    };
  }

  async listAuditLogs(query: AdminAuditLogQueryDto) {
    const qb = this.auditLogs.createQueryBuilder('log');
    if (query.actorType) qb.andWhere('log.actor_type = :actorType', { actorType: query.actorType });
    if (query.action) qb.andWhere('log.action LIKE :action', { action: `%${query.action}%` });
    if (query.resourceType) qb.andWhere('log.resource_type = :resourceType', { resourceType: query.resourceType });
    if (query.from) qb.andWhere('log.created_at >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('log.created_at <= :to', { to: new Date(query.to) });
    qb.orderBy('log.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const adminIds = [...new Set(rows.map((row) => row.adminUserId).filter((id): id is string => Boolean(id)))];
    const userIds = [...new Set(rows.map((row) => row.actorUserId).filter((id): id is string => Boolean(id)))];
    const [admins, users] = await Promise.all([
      adminIds.length ? this.dataSource.getRepository(AdminUser).find({ where: { id: In(adminIds) } }) : [],
      userIds.length ? this.users.find({ where: { id: In(userIds) } }) : [],
    ]);
    const adminById = new Map(admins.map((admin) => [admin.id, admin]));
    const userById = new Map(users.map((user) => [user.id, user]));
    return paginated(
      rows.map((log) => {
        const admin = log.adminUserId ? adminById.get(log.adminUserId) : undefined;
        const user = log.actorUserId ? userById.get(log.actorUserId) : undefined;
        return {
          id: String(log.id),
          actorType: log.actorType,
          actor: admin
            ? { id: admin.publicId, email: admin.email, displayName: admin.displayName }
            : user
              ? { id: user.publicId, email: user.email, displayName: user.displayName }
              : null,
          action: log.action,
          resourceType: log.resourceType,
          resourceId: log.resourceId,
          beforeSummary: log.beforeSummary,
          afterSummary: log.afterSummary,
          ip: log.ip,
          createdAt: log.createdAt,
        };
      }),
      total,
      query.page,
      query.pageSize,
    );
  }

  private async decorateTasks(rows: ReviewTask[]) {
    if (!rows.length) return [];
    const storeAppIds = [...new Set(rows.map((row) => row.storeAppId))];
    const workspaceIds = [...new Set(rows.map((row) => row.workspaceId))];
    const [storeApps, workspaces] = await Promise.all([
      this.storeApps.find({ where: { id: In(storeAppIds) } }),
      this.workspaces.find({ where: { id: In(workspaceIds) } }),
    ]);
    const applicationIds = [...new Set(storeApps.map((storeApp) => storeApp.applicationId))];
    const applications = applicationIds.length
      ? await this.applications.find({ where: { id: In(applicationIds) } })
      : [];
    const storeAppById = new Map(storeApps.map((storeApp) => [storeApp.id, storeApp]));
    const workspaceById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
    const applicationById = new Map(applications.map((application) => [application.id, application]));
    return rows.map((task) => {
      const storeApp = storeAppById.get(task.storeAppId);
      const workspace = workspaceById.get(task.workspaceId);
      const application = storeApp ? applicationById.get(storeApp.applicationId) : undefined;
      return {
        id: task.publicId,
        taskType: task.taskType,
        status: task.status,
        priority: task.priority,
        attempts: task.attempts,
        maxAttempts: task.maxAttempts,
        scheduledAt: task.scheduledAt,
        nextRetryAt: task.nextRetryAt,
        startedAt: task.startedAt,
        finishedAt: task.finishedAt,
        lockedUntil: task.lockedUntil,
        fetchedCount: task.fetchedCount,
        insertedCount: task.insertedCount,
        updatedCount: task.updatedCount,
        errorCode: task.errorCode,
        errorMessage: task.errorMessage,
        workspace: workspace ? { id: workspace.publicId, name: workspace.name } : null,
        application: application ? { id: application.publicId, name: application.name } : null,
        storeApp: storeApp
          ? {
              id: storeApp.publicId,
              storeType: storeApp.storeType,
              externalAppId: storeApp.externalAppId,
            }
          : null,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      };
    });
  }

  private async recordAudit(
    audit: AdminAuditMeta,
    action: string,
    resourceType: string,
    resourceId: string,
    beforeSummary: Record<string, unknown> | null,
    afterSummary: Record<string, unknown> | null,
  ): Promise<void> {
    await this.auditLogs.save(
      this.auditLogs.create({
        adminUserId: audit.adminUserId,
        actorType: 'admin',
        action,
        resourceType,
        resourceId,
        beforeSummary,
        afterSummary,
        ip: audit.ip ?? null,
        userAgent: audit.userAgent ?? null,
      }),
    );
  }
}
