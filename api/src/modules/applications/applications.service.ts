import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { paginated } from '../../common/dto/pagination.dto';
import { DomainException } from '../../common/errors/domain.exception';
import { newPublicId } from '../../common/utils/id';
import {
  Application,
  ApplicationStore,
  Review,
  ReviewEvent,
  ReviewNote,
  ReviewTask,
  ReviewTaskAttempt,
  StoreApp,
  StoreConnection,
  StoreSyncConfig,
} from '../../database/entities';
import type { StoreType } from '../../database/entities/store.entities';

/** 建策略时缺商店应用 ID 的提示：告诉用户去应用详情的「商店配置」里补哪个字段 */
/** 各市场要求的商店应用 ID（新增市场在这里补一行即可，不是数据库列） */
const STORE_LABELS: Partial<Record<StoreType, string>> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: '华为应用市场',
  mock: '演示商店',
};

const STORE_APP_ID_HINTS: Partial<Record<StoreType, string>> = {
  apple: 'App Store 数字 ID',
  google: 'Package Name',
  huawei: '华为 App ID',
};
import {
  ApplicationQueryDto,
  CreateApplicationDto,
  CreateApplicationStoreDto,
  CreateStoreAppDto,
  StoreAppListQueryDto,
  StoreAppQueryDto,
  UpdateApplicationDto,
  UpdateApplicationStoreDto,
  UpdateStoreAppDto,
} from './applications.dto';

interface AppStats {
  storeAppCount: number;
  enabledStoreAppCount: number;
  lastSyncedAt: Date | null;
  reviewCount: number;
  newReviews7d: number;
  averageRating: number | null;
  officialRating: number | null;
  officialRatingCount: number | null;
}

export interface PublicApplicationStore {
  id: string;
  storeType: StoreType;
  externalAppId: string;
  displayName: string | null;
  storeUrl: string | null;
  status: 'active' | 'disabled';
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicApplication {
  id: string;
  name: string;
  iconUrl: string | null;
  bundleId: string | null;
  packageName: string | null;
  /** 该应用在哪些商店上架、各自的应用 ID；同步策略从这里取 ID */
  stores: PublicApplicationStore[];
  description: string | null;
  status: 'active' | 'archived';
  storeAppCount: number;
  enabledStoreAppCount: number;
  lastSyncedAt: Date | null;
  reviewCount: number;
  newReviews7d: number;
  averageRating: number | null;
  /** 商店公开页展示的评分（多商店按评分人数加权） */
  officialRating: number | null;
  officialRatingCount: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicStoreApp {
  id: string;
  applicationId: string;
  application: { id: string; name: string; iconUrl: string | null } | null;
  storeType: StoreType;
  externalAppId: string;
  countryCode: string;
  storeUrl: string | null;
  displayName: string | null;
  iconUrl: string | null;
  status: 'active' | 'paused' | 'disabled';
  officialRating: number | null;
  officialRatingCount: number | null;
  officialRatingUpdatedAt: Date | null;
  connection: { id: string; name: string; status: string } | null;
  sync: {
    enabled: boolean;
    intervalMinutes: number;
    nextSyncAt: Date | null;
    lastStartedAt: Date | null;
    lastSyncedAt: Date | null;
    lastErrorAt: Date | null;
    lastErrorCode: string | null;
    lastErrorMessage: string | null;
  } | null;
  reviewCount: number;
  lastReviewAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    @InjectRepository(ApplicationStore) private readonly appStores: Repository<ApplicationStore>,
    @InjectRepository(StoreApp) private readonly storeApps: Repository<StoreApp>,
    @InjectRepository(StoreConnection) private readonly connections: Repository<StoreConnection>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
  ) {}

  async list(workspaceId: string, query: ApplicationQueryDto) {
    const qb = this.applications
      .createQueryBuilder('app')
      .where('app.workspace_id = :workspaceId', { workspaceId });
    if (query.status) qb.andWhere('app.status = :status', { status: query.status });
    else qb.andWhere('app.status != :archivedStatus', { archivedStatus: 'archived' });
    if (query.keyword) {
      qb.andWhere(
        '(app.name LIKE :keyword OR app.bundle_id LIKE :keyword OR app.package_name LIKE :keyword)',
        { keyword: `%${query.keyword.trim()}%` },
      );
    }
    qb.orderBy('app.created_at', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const stats = await this.statsFor(workspaceId, rows.map((row) => row.id));
    const stores = await this.storesFor(rows.map((row) => row.id));
    return paginated(
      rows.map((row) => this.toPublicApplication(row, stats.get(row.id), stores.get(row.id))),
      total,
      query.page,
      query.pageSize,
    );
  }

  async create(workspaceId: string, dto: CreateApplicationDto): Promise<PublicApplication> {
    const application = this.applications.create({
      publicId: newPublicId(),
      workspaceId,
      name: dto.name.trim(),
      iconUrl: dto.iconUrl?.trim() || null,
      bundleId: dto.bundleId?.trim() || null,
      packageName: dto.packageName?.trim() || null,
      description: dto.description?.trim() || null,
      status: 'active',
    });
    await this.applications.save(application);
    return this.toPublicApplication(application, undefined);
  }

  async detail(workspaceId: string, publicId: string) {
    const application = await this.find(workspaceId, publicId);
    const storeApps = await this.storeApps.find({
      where: { applicationId: application.id, status: Not('disabled') },
      order: { createdAt: 'ASC' },
    });
    const stats = await this.statsFor(workspaceId, [application.id]);
    const [configs, connections, reviewStats] = await Promise.all([
      storeApps.length
        ? this.dataSource.getRepository(StoreSyncConfig).find({ where: storeApps.map((app) => ({ storeAppId: app.id })) })
        : Promise.resolve([]),
      storeApps.some((app) => app.storeConnectionId)
        ? this.connections
            .createQueryBuilder('connection')
            .where('connection.workspace_id = :workspaceId', { workspaceId })
            .andWhere('connection.id IN (:...connectionIds)', {
              connectionIds: storeApps
                .map((app) => app.storeConnectionId)
                .filter((id): id is string => Boolean(id)),
            })
            .getMany()
        : Promise.resolve([]),
      storeApps.length
        ? this.reviews
            .createQueryBuilder('r')
            .select('r.store_app_id', 'storeAppId')
            .addSelect('COUNT(*)', 'count')
            .addSelect('MAX(r.source_created_at)', 'lastReviewAt')
            .where('r.store_app_id IN (:...ids)', { ids: storeApps.map((app) => app.id) })
            .groupBy('r.store_app_id')
            .getRawMany<{ storeAppId: string; count: string; lastReviewAt: Date | null }>()
        : Promise.resolve([]),
    ]);

    const storeConfigs = await this.appStores.find({
      where: { applicationId: application.id },
      order: { createdAt: 'ASC' },
    });
    const configByApp = new Map(configs.map((config) => [config.storeAppId, config]));
    const connectionById = new Map(connections.map((connection) => [connection.id, connection]));
    const reviewByApp = new Map(reviewStats.map((row) => [String(row.storeAppId), row]));

    return {
      ...this.toPublicApplication(
        application,
        stats.get(application.id),
        storeConfigs.map((row) => this.toPublicStore(row)),
      ),
      storeApps: storeApps.map((storeApp) =>
        this.toPublicStoreApp(
          storeApp,
          configByApp.get(storeApp.id),
          storeApp.storeConnectionId ? connectionById.get(storeApp.storeConnectionId) : undefined,
          reviewByApp.get(storeApp.id),
        ),
      ),
    };
  }

  /**
   * 商店应用 ID 来自应用的「商店配置」（`application_stores` 一行一个市场），
   * 建策略时不再要求填写，缺少时提示先去应用详情页补。
   */
  private async defaultExternalAppId(application: Application, storeType: StoreType): Promise<string> {
    const store = await this.appStores.findOne({
      where: { applicationId: application.id, storeType, status: 'active' },
    });
    if (store?.externalAppId) return store.externalAppId;
    if (storeType === 'mock') {
      return application.bundleId ?? application.packageName ?? `demo-${application.publicId.slice(-6)}`;
    }
    // 只有 Google Play 的包名可以兜底（Play 评论接口本来就按包名取）；Apple / 华为必须用各自市场的数字 ID
    if (storeType === 'google') return application.packageName ?? '';
    return '';
  }

  /** 商店配置里的 ID 改了，把已建的同步策略一起改掉，避免两处各写一份。 */
  private async syncStoreAppIdentifiers(
    applicationId: string,
    storeType: StoreType,
    externalAppId: string,
  ): Promise<void> {
    if (!externalAppId) return;
    await this.storeApps.update({ applicationId, storeType }, { externalAppId });
  }

  async update(
    workspaceId: string,
    publicId: string,
    dto: UpdateApplicationDto,
  ): Promise<PublicApplication> {
    const application = await this.find(workspaceId, publicId);
    if (dto.name !== undefined) application.name = dto.name.trim();
    if (dto.iconUrl !== undefined) application.iconUrl = dto.iconUrl?.trim() || null;
    if (dto.bundleId !== undefined) application.bundleId = dto.bundleId?.trim() || null;
    if (dto.packageName !== undefined) application.packageName = dto.packageName?.trim() || null;
    if (dto.description !== undefined) application.description = dto.description?.trim() || null;
    if (dto.status !== undefined) application.status = dto.status;
    await this.applications.save(application);

    if (dto.status === 'archived') {
      await this.pauseStoreApps(application.id);
    }
    const stats = await this.statsFor(workspaceId, [application.id]);
    return this.toPublicApplication(application, stats.get(application.id));
  }

  async archive(workspaceId: string, publicId: string): Promise<void> {
    const application = await this.find(workspaceId, publicId);
    await this.dataSource.transaction(async (manager) => {
      application.status = 'archived';
      await manager.save(application);
      const storeApps = await manager.find(StoreApp, { where: { applicationId: application.id } });
      for (const storeApp of storeApps) {
        storeApp.status = 'disabled';
        await manager.save(storeApp);
        await manager.update(
          StoreSyncConfig,
          { storeAppId: storeApp.id },
          { enabled: false, nextSyncAt: null },
        );
      }
    });
  }

  /** 彻底删除应用：级联清理评价、评价事件/备注、同步策略、采集任务与任务尝试记录，不可恢复。 */
  async purge(workspaceId: string, publicId: string): Promise<void> {
    const application = await this.find(workspaceId, publicId);
    await this.dataSource.transaction(async (manager) => {
      const reviews = await manager.find(Review, {
        where: { applicationId: application.id },
        select: ['id'],
      });
      const reviewIds = reviews.map((row) => row.id);
      if (reviewIds.length) {
        await manager.delete(ReviewNote, { reviewId: In(reviewIds) });
        await manager.delete(ReviewEvent, { reviewId: In(reviewIds) });
        await manager.delete(Review, { id: In(reviewIds) });
      }

      const storeApps = await manager.find(StoreApp, { where: { applicationId: application.id } });
      const storeAppIds = storeApps.map((row) => row.id);
      if (storeAppIds.length) {
        const tasks = await manager.find(ReviewTask, {
          where: { storeAppId: In(storeAppIds) },
          select: ['id'],
        });
        const taskIds = tasks.map((row) => row.id);
        if (taskIds.length) await manager.delete(ReviewTaskAttempt, { taskId: In(taskIds) });
        await manager.delete(ReviewTask, { storeAppId: In(storeAppIds) });
        await manager.delete(StoreSyncConfig, { storeAppId: In(storeAppIds) });
        await manager.delete(StoreApp, { id: In(storeAppIds) });
      }

      await manager.delete(Application, { id: application.id });
    });
  }

  async listStoreApps(workspaceId: string, applicationPublicId: string, query: StoreAppQueryDto) {
    const application = await this.find(workspaceId, applicationPublicId);
    const where: Record<string, unknown> = { applicationId: application.id };
    if (query.storeType) where.storeType = query.storeType;
    if (query.status) where.status = query.status;

    const [rows, total] = await this.storeApps.findAndCount({
      where,
      order: { createdAt: 'ASC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    const items = await this.decorateStoreApps(workspaceId, rows);
    return paginated(items, total, query.page, query.pageSize);
  }

  /** 工作区级同步策略列表：跨应用列出所有市场绑定及其采集配置。 */
  async listAllStoreApps(workspaceId: string, query: StoreAppListQueryDto) {
    const qb = this.storeApps
      .createQueryBuilder('sa')
      .innerJoin(Application, 'app', 'app.id = sa.application_id')
      .where('sa.workspace_id = :workspaceId', { workspaceId })
      // 已归档应用的数据不再展示：其同步策略一并隐藏
      .andWhere('app.status != :archivedStatus', { archivedStatus: 'archived' });
    // disabled = 已删除（软删，保留历史评价的关联），默认不展示；paused（暂停）仍可见可编辑
    if (query.status) {
      qb.andWhere('sa.status = :status', { status: query.status });
    } else {
      qb.andWhere('sa.status != :disabledStatus', { disabledStatus: 'disabled' });
    }
    if (query.storeType) qb.andWhere('sa.store_type = :storeType', { storeType: query.storeType });
    if (query.applicationId) {
      qb.andWhere('app.public_id = :applicationPublicId', { applicationPublicId: query.applicationId });
    }
    if (query.keyword) {
      qb.andWhere(
        '(sa.external_app_id LIKE :keyword OR sa.display_name LIKE :keyword OR app.name LIKE :keyword)',
        { keyword: `%${query.keyword.trim()}%` },
      );
    }
    qb.orderBy('sa.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await this.decorateStoreApps(workspaceId, rows);
    return paginated(items, total, query.page, query.pageSize);
  }

  /** 手动执行一次采集：立即排队一个同步任务（同一绑定同时只允许一个任务）。 */
  async triggerSync(
    workspaceId: string,
    storeAppPublicId: string,
  ): Promise<{ taskId: string; queuedAt: Date }> {
    return this.dataSource.transaction(async (manager) => {
      const storeApp = await manager.findOne(StoreApp, {
        where: { workspaceId, publicId: storeAppPublicId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!storeApp) {
        throw DomainException.notFound('STORE_APP_NOT_FOUND', 'Store app binding not found');
      }
      if (storeApp.status !== 'active') {
        throw DomainException.unprocessable(
          'STORE_APP_NOT_ACTIVE',
          '该同步策略已停用，请先启用后再执行',
        );
      }
      const activeTasks = await manager.find(ReviewTask, {
        where: { storeAppId: storeApp.id, status: In(['pending', 'running']) },
        order: { scheduledAt: 'ASC' },
      });
      const now = Date.now();
      /** 排队超过该时长仍未被工作函数领取，视为调度器/工作函数未运行，手动执行直接接管。 */
      const staleMs = 15 * 60_000;
      const fresh = activeTasks.filter((task) => {
        if (task.status === 'running') return true;
        // 已排好重试时间的任务说明工作函数在处理，不算僵死
        if (task.nextRetryAt) return true;
        const since = new Date(task.scheduledAt ?? task.createdAt ?? new Date()).getTime();
        return now - since < staleMs;
      });
      if (fresh.length > 0) {
        const blocking = fresh[0];
        const since = new Date(blocking.scheduledAt).getTime();
        const waitedMinutes = Math.max(0, Math.round((now - since) / 60_000));
        throw DomainException.conflict(
          'SYNC_ALREADY_RUNNING',
          blocking.status === 'running'
            ? '该策略已有采集任务正在执行中，请稍后再试'
            : `该策略已有采集任务在排队中（已等待 ${waitedMinutes} 分钟），请稍后再试`,
        );
      }
      // 把长期pending（工作函数未运行）的旧任务标记为取消，避免永久阻塞手动执行
      for (const task of activeTasks) {
        task.status = 'cancelled';
        task.errorCode = 'STALE_QUEUED';
        task.errorMessage = '排队超时未被执行，已被手动执行替代';
        task.finishedAt = new Date();
        await manager.save(task);
      }

      const queuedAt = new Date();
      const task = manager.create(ReviewTask, {
        publicId: newPublicId(),
        workspaceId,
        storeAppId: storeApp.id,
        taskType: 'sync_reviews',
        status: 'pending',
        priority: 1,
        attempts: 0,
        maxAttempts: 5,
        scheduledAt: queuedAt,
      });
      await manager.save(task);

      const config = await manager.findOne(StoreSyncConfig, { where: { storeAppId: storeApp.id } });
      if (config) {
        config.lastStartedAt = queuedAt;
        config.nextSyncAt = new Date(queuedAt.getTime() + config.intervalMinutes * 60_000);
        await manager.save(config);
      }
      return { taskId: task.publicId, queuedAt };
    });
  }

  async listApplicationStores(
    workspaceId: string,
    applicationPublicId: string,
  ): Promise<PublicApplicationStore[]> {
    const application = await this.find(workspaceId, applicationPublicId);
    const rows = await this.appStores.find({
      where: { applicationId: application.id },
      order: { createdAt: 'ASC' },
    });
    return rows.map((row) => this.toPublicStore(row));
  }

  /** 新增一个商店配置（一个应用 × 一个市场一行）；演示商店不需要配置。 */
  async addApplicationStore(
    workspaceId: string,
    applicationPublicId: string,
    dto: CreateApplicationStoreDto,
  ): Promise<PublicApplicationStore> {
    const application = await this.find(workspaceId, applicationPublicId);
    if (dto.storeType === 'mock') {
      throw DomainException.badRequest('STORE_TYPE_NOT_CONFIGURABLE', '演示商店不需要商店配置');
    }
    const existing = await this.appStores.findOne({
      where: { applicationId: application.id, storeType: dto.storeType },
    });
    if (existing) {
      throw DomainException.conflict('APPLICATION_STORE_EXISTS', '该应用已配置过这个商店');
    }
    const store = this.appStores.create({
      publicId: newPublicId(),
      workspaceId,
      applicationId: application.id,
      storeType: dto.storeType,
      externalAppId: dto.externalAppId?.trim() ?? '',
      displayName: dto.displayName?.trim() || null,
      storeUrl: dto.storeUrl?.trim() || null,
      status: dto.status ?? 'active',
    });
    await this.appStores.save(store);
    if (store.externalAppId) {
      await this.syncStoreAppIdentifiers(application.id, store.storeType, store.externalAppId);
    }
    return this.toPublicStore(store);
  }

  async updateApplicationStore(
    workspaceId: string,
    storePublicId: string,
    dto: UpdateApplicationStoreDto,
  ): Promise<PublicApplicationStore> {
    const store = await this.findApplicationStore(workspaceId, storePublicId);
    if (dto.externalAppId !== undefined) store.externalAppId = dto.externalAppId.trim();
    if (dto.displayName !== undefined) store.displayName = dto.displayName?.trim() || null;
    if (dto.storeUrl !== undefined) store.storeUrl = dto.storeUrl?.trim() || null;
    if (dto.status !== undefined) store.status = dto.status;
    await this.appStores.save(store);
    if (dto.externalAppId !== undefined) {
      await this.syncStoreAppIdentifiers(store.applicationId, store.storeType, store.externalAppId);
    }
    return this.toPublicStore(store);
  }

  /** 删除商店配置；已建的同步策略会继续保留自己的 ID，所以要先把策略删掉才能移除配置。 */
  async removeApplicationStore(workspaceId: string, storePublicId: string): Promise<void> {
    const store = await this.findApplicationStore(workspaceId, storePublicId);
    const bound = await this.storeApps.count({
      where: {
        applicationId: store.applicationId,
        storeType: store.storeType,
        status: Not('disabled'),
      },
    });
    if (bound > 0) {
      throw DomainException.conflict(
        'APPLICATION_STORE_IN_USE',
        `该商店还有 ${bound} 条同步策略在使用，先删除这些策略再移除商店配置`,
      );
    }
    await this.appStores.delete({ id: store.id });
  }

  private async findApplicationStore(
    workspaceId: string,
    storePublicId: string,
  ): Promise<ApplicationStore> {
    const store = await this.appStores.findOne({ where: { workspaceId, publicId: storePublicId } });
    if (!store) {
      throw DomainException.notFound('APPLICATION_STORE_NOT_FOUND', '商店配置不存在');
    }
    return store;
  }

  private async storesFor(appIds: string[]): Promise<Map<string, PublicApplicationStore[]>> {
    const result = new Map<string, PublicApplicationStore[]>();
    if (!appIds.length) return result;
    const rows = await this.appStores.find({
      where: { applicationId: In(appIds) },
      order: { createdAt: 'ASC' },
    });
    for (const row of rows) {
      const list = result.get(row.applicationId) ?? [];
      list.push(this.toPublicStore(row));
      result.set(row.applicationId, list);
    }
    return result;
  }

  private toPublicStore(store: ApplicationStore): PublicApplicationStore {
    return {
      id: store.publicId,
      storeType: store.storeType,
      externalAppId: store.externalAppId,
      displayName: store.displayName,
      storeUrl: store.storeUrl,
      status: store.status,
      createdAt: store.createdAt,
      updatedAt: store.updatedAt,
    };
  }

  async addStoreApp(
    workspaceId: string,
    applicationPublicId: string,
    dto: CreateStoreAppDto,
  ): Promise<PublicStoreApp> {
    const application = await this.find(workspaceId, applicationPublicId);

    let connection: StoreConnection | null = null;
    if (dto.storeConnectionId) {
      connection = await this.connections.findOne({
        where: { workspaceId, publicId: dto.storeConnectionId },
      });
      if (!connection) {
        throw DomainException.notFound('STORE_CONNECTION_NOT_FOUND', 'Store connection not found');
      }
      if (connection.storeType !== dto.storeType) {
        throw DomainException.badRequest(
          'STORE_TYPE_MISMATCH',
          `Connection is for ${connection.storeType}, not ${dto.storeType}`,
        );
      }
      if (connection.status !== 'active') {
        throw DomainException.unprocessable(
          'STORE_CONNECTION_NOT_ACTIVE',
          'Store connection must be active before binding an app',
        );
      }
    } else if (dto.storeType !== 'mock') {
      throw DomainException.badRequest(
        'STORE_CONNECTION_REQUIRED',
        'A store connection is required for this store type',
      );
    }

    const countryCode = (dto.countryCode ?? 'US').toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      throw DomainException.badRequest('INVALID_COUNTRY_CODE', 'countryCode must be a 2-letter code');
    }
    const externalAppId = (dto.externalAppId ?? (await this.defaultExternalAppId(application, dto.storeType))).trim();
    if (!externalAppId) {
      throw DomainException.unprocessable(
        'STORE_APP_ID_REQUIRED',
        `${STORE_APP_ID_HINTS[dto.storeType] ?? '商店应用 ID'} 需要先在应用详情的「商店配置」里填写`,
      );
    }

    // 一个应用 × 一个商店只能有一条策略：同一商店的应用 ID 相同，两条策略会采回同一批评论（重复评论的来源）。
    const siblings = await this.storeApps.find({
      where: { applicationId: application.id, storeType: dto.storeType },
      order: { id: 'ASC' },
    });
    const existing = siblings[0] ?? null;
    if (siblings.some((row) => row.status !== 'disabled')) {
      throw DomainException.conflict(
        'STORE_APP_ALREADY_BOUND',
        `该应用在 ${STORE_LABELS[dto.storeType] ?? dto.storeType} 已经有一条同步策略，请直接编辑已有的策略`,
      );
    }

    const storeApp =
      existing ??
      this.storeApps.create({
        publicId: newPublicId(),
        workspaceId,
        applicationId: application.id,
        storeConnectionId: connection?.id ?? null,
        storeType: dto.storeType,
        externalAppId,
        countryCode,
      });
    storeApp.storeConnectionId = connection?.id ?? null;
    storeApp.externalAppId = externalAppId;
    storeApp.countryCode = countryCode;
    storeApp.storeUrl = dto.storeUrl?.trim() || null;
    storeApp.displayName = dto.displayName?.trim() || null;
    storeApp.iconUrl = dto.iconUrl?.trim() || null;
    storeApp.status = 'active';

    const enabled = dto.enabled !== false;
    const intervalMinutes = dto.intervalMinutes ?? 15;

    await this.dataSource.transaction(async (manager) => {
      await manager.save(storeApp);
      const config = await manager.findOne(StoreSyncConfig, { where: { storeAppId: storeApp.id } });
      if (config) {
        config.enabled = enabled;
        config.intervalMinutes = intervalMinutes;
        config.nextSyncAt = enabled ? new Date() : null;
        await manager.save(config);
      } else {
        await manager.save(
          manager.create(StoreSyncConfig, {
            workspaceId,
            storeAppId: storeApp.id,
            enabled,
            intervalMinutes,
            nextSyncAt: enabled ? new Date() : null,
          }),
        );
      }
    });

    const items = await this.decorateStoreApps(workspaceId, [storeApp]);
    return items[0];
  }

  async updateStoreApp(
    workspaceId: string,
    storeAppPublicId: string,
    dto: UpdateStoreAppDto,
  ): Promise<PublicStoreApp> {
    const storeApp = await this.findStoreApp(workspaceId, storeAppPublicId);
    if (dto.countryCode !== undefined) storeApp.countryCode = dto.countryCode.toUpperCase();
    if (dto.storeUrl !== undefined) storeApp.storeUrl = dto.storeUrl?.trim() || null;
    if (dto.displayName !== undefined) storeApp.displayName = dto.displayName?.trim() || null;
    if (dto.iconUrl !== undefined) storeApp.iconUrl = dto.iconUrl?.trim() || null;
    if (dto.status !== undefined) storeApp.status = dto.status;
    if (dto.externalAppId !== undefined && dto.externalAppId.trim() !== storeApp.externalAppId) {
      const externalAppId = dto.externalAppId.trim();
      if (storeApp.storeConnectionId) {
        const duplicate = await this.storeApps.findOne({
          where: {
            storeType: storeApp.storeType,
            storeConnectionId: storeApp.storeConnectionId,
            externalAppId,
            countryCode: dto.countryCode ? dto.countryCode.toUpperCase() : storeApp.countryCode,
          },
        });
        if (duplicate && duplicate.id !== storeApp.id) {
          throw DomainException.conflict('STORE_APP_DUPLICATED', '该商店应用已存在相同市场与国家/地区的绑定');
        }
      }
      storeApp.externalAppId = externalAppId;
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.save(storeApp);
      let config = await manager.findOne(StoreSyncConfig, { where: { storeAppId: storeApp.id } });
      if (!config) {
        config = manager.create(StoreSyncConfig, {
          workspaceId,
          storeAppId: storeApp.id,
          enabled: storeApp.status === 'active',
          intervalMinutes: dto.intervalMinutes ?? 15,
          nextSyncAt: storeApp.status === 'active' ? new Date() : null,
        });
      }
      if (dto.intervalMinutes !== undefined) config.intervalMinutes = dto.intervalMinutes;
      if (dto.enabled !== undefined) config.enabled = dto.enabled;
      if (storeApp.status !== 'active') config.enabled = false;
      if (!config.enabled) {
        config.nextSyncAt = null;
      } else if (!config.nextSyncAt) {
        config.nextSyncAt = new Date();
      }
      await manager.save(config);
    });

    const items = await this.decorateStoreApps(workspaceId, [storeApp]);
    return items[0];
  }

  async removeStoreApp(workspaceId: string, storeAppPublicId: string): Promise<void> {
    const storeApp = await this.findStoreApp(workspaceId, storeAppPublicId);
    await this.dataSource.transaction(async (manager) => {
      storeApp.status = 'disabled';
      await manager.save(storeApp);
      await manager.update(
        StoreSyncConfig,
        { storeAppId: storeApp.id },
        { enabled: false, nextSyncAt: null },
      );
    });
  }

  async find(workspaceId: string, publicId: string): Promise<Application> {
    const application = await this.applications.findOne({ where: { workspaceId, publicId } });
    if (!application) {
      throw DomainException.notFound('APPLICATION_NOT_FOUND', 'Application not found');
    }
    return application;
  }

  async findStoreApp(workspaceId: string, publicId: string): Promise<StoreApp> {
    const storeApp = await this.storeApps.findOne({ where: { workspaceId, publicId } });
    if (!storeApp) {
      throw DomainException.notFound('STORE_APP_NOT_FOUND', 'Store app binding not found');
    }
    return storeApp;
  }

  private async pauseStoreApps(applicationId: string): Promise<void> {
    const storeApps = await this.storeApps.find({ where: { applicationId } });
    for (const storeApp of storeApps) {
      storeApp.status = 'paused';
      await this.storeApps.save(storeApp);
      await this.dataSource
        .getRepository(StoreSyncConfig)
        .update({ storeAppId: storeApp.id }, { enabled: false, nextSyncAt: null });
    }
  }

  private async statsFor(workspaceId: string, appIds: string[]): Promise<Map<string, AppStats>> {
    const result = new Map<string, AppStats>();
    if (!appIds.length) return result;

    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [storeRows, syncRows, reviewRows] = await Promise.all([
      this.storeApps
        .createQueryBuilder('sa')
        .select('sa.application_id', 'applicationId')
        .addSelect('COUNT(*)', 'storeAppCount')
        .addSelect('SUM(CASE WHEN sa.status = :active THEN 1 ELSE 0 END)', 'enabledStoreAppCount')
        .addSelect(
          'SUM(CASE WHEN sa.official_rating IS NULL THEN 0 ELSE sa.official_rating * COALESCE(sa.official_rating_count, 1) END)',
          'officialWeighted',
        )
        .addSelect(
          'SUM(CASE WHEN sa.official_rating IS NULL THEN 0 ELSE COALESCE(sa.official_rating_count, 1) END)',
          'officialWeight',
        )
        .addSelect('SUM(COALESCE(sa.official_rating_count, 0))', 'officialRatingCount')
        .where('sa.workspace_id = :workspaceId', { workspaceId })
        .andWhere('sa.application_id IN (:...appIds)', { appIds })
        .andWhere('sa.status != :disabledStatus', { disabledStatus: 'disabled' })
        .setParameter('active', 'active')
        .groupBy('sa.application_id')
        .getRawMany<{
          applicationId: string;
          storeAppCount: string;
          enabledStoreAppCount: string;
          officialWeighted: string | null;
          officialWeight: string | null;
          officialRatingCount: string | null;
        }>(),
      this.dataSource
        .getRepository(StoreSyncConfig)
        .createQueryBuilder('sync')
        .leftJoin(StoreApp, 'sa', 'sa.id = sync.store_app_id')
        .select('sa.application_id', 'applicationId')
        .addSelect('MAX(sync.last_synced_at)', 'lastSyncedAt')
        .where('sync.workspace_id = :workspaceId', { workspaceId })
        .andWhere('sa.application_id IN (:...appIds)', { appIds })
        .andWhere('sa.status != :disabledStatus', { disabledStatus: 'disabled' })
        .groupBy('sa.application_id')
        .getRawMany<{ applicationId: string; lastSyncedAt: Date | null }>(),
      this.reviews
        .createQueryBuilder('r')
        .select('r.application_id', 'applicationId')
        .addSelect('COUNT(*)', 'reviewCount')
        .addSelect('SUM(CASE WHEN r.source_created_at >= :since THEN 1 ELSE 0 END)', 'newReviews7d')
        .addSelect('AVG(r.rating)', 'avgRating')
        .where('r.workspace_id = :workspaceId', { workspaceId })
        .andWhere('r.application_id IN (:...appIds)', { appIds })
        .setParameter('since', since)
        .groupBy('r.application_id')
        .getRawMany<{
          applicationId: string;
          reviewCount: string;
          newReviews7d: string;
          avgRating: string | null;
        }>(),
    ]);

    const storeMap = new Map(storeRows.map((row) => [String(row.applicationId), row]));
    const syncMap = new Map(syncRows.map((row) => [String(row.applicationId), row]));
    const reviewMap = new Map(reviewRows.map((row) => [String(row.applicationId), row]));

    for (const appId of appIds) {
      const store = storeMap.get(appId);
      const sync = syncMap.get(appId);
      const review = reviewMap.get(appId);
      result.set(appId, {
        storeAppCount: Number(store?.storeAppCount ?? 0),
        enabledStoreAppCount: Number(store?.enabledStoreAppCount ?? 0),
        lastSyncedAt: sync?.lastSyncedAt ?? null,
        reviewCount: Number(review?.reviewCount ?? 0),
        newReviews7d: Number(review?.newReviews7d ?? 0),
        averageRating: review?.avgRating == null ? null : Number(Number(review.avgRating).toFixed(2)),
        officialRating:
          store?.officialWeight && Number(store.officialWeight) > 0
            ? Number((Number(store.officialWeighted ?? 0) / Number(store.officialWeight)).toFixed(2))
            : null,
        officialRatingCount:
          store?.officialRatingCount && Number(store.officialRatingCount) > 0
            ? Number(store.officialRatingCount)
            : null,
      });
    }
    return result;
  }

  private async decorateStoreApps(workspaceId: string, rows: StoreApp[]): Promise<PublicStoreApp[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const applicationIds = [...new Set(rows.map((row) => row.applicationId))];
    const [configs, connections, reviewRows, applications] = await Promise.all([
      this.dataSource.getRepository(StoreSyncConfig).find({ where: ids.map((id) => ({ storeAppId: id })) }),
      this.connections.find({ where: { workspaceId } }),
      this.reviews
        .createQueryBuilder('r')
        .select('r.store_app_id', 'storeAppId')
        .addSelect('COUNT(*)', 'count')
        .addSelect('MAX(r.source_created_at)', 'lastReviewAt')
        .where('r.store_app_id IN (:...ids)', { ids })
        .groupBy('r.store_app_id')
        .getRawMany<{ storeAppId: string; count: string; lastReviewAt: Date | null }>(),
      this.applications.find({
        where: applicationIds.map((applicationId) => ({ id: applicationId })),
      }),
    ]);
    const configByApp = new Map(configs.map((config) => [config.storeAppId, config]));
    const connectionById = new Map(connections.map((connection) => [connection.id, connection]));
    const reviewByApp = new Map(reviewRows.map((row) => [String(row.storeAppId), row]));
    const applicationById = new Map(applications.map((application) => [application.id, application]));
    return rows.map((row) =>
      this.toPublicStoreApp(
        row,
        configByApp.get(row.id),
        row.storeConnectionId ? connectionById.get(row.storeConnectionId) : undefined,
        reviewByApp.get(row.id),
        applicationById.get(row.applicationId),
      ),
    );
  }

  private toPublicApplication(
    application: Application,
    stats?: AppStats,
    stores?: PublicApplicationStore[],
  ): PublicApplication {
    return {
      id: application.publicId,
      name: application.name,
      iconUrl: application.iconUrl,
      bundleId: application.bundleId,
      packageName: application.packageName,
      stores: stores ?? [],
      description: application.description,
      status: application.status,
      storeAppCount: stats?.storeAppCount ?? 0,
      enabledStoreAppCount: stats?.enabledStoreAppCount ?? 0,
      lastSyncedAt: stats?.lastSyncedAt ?? null,
      reviewCount: stats?.reviewCount ?? 0,
      newReviews7d: stats?.newReviews7d ?? 0,
      averageRating: stats?.averageRating ?? null,
      officialRating: stats?.officialRating ?? null,
      officialRatingCount: stats?.officialRatingCount ?? null,
      createdAt: application.createdAt,
      updatedAt: application.updatedAt,
    };
  }

  private toPublicStoreApp(
    storeApp: StoreApp,
    config: StoreSyncConfig | undefined,
    connection: StoreConnection | undefined,
    review?: { count: string; lastReviewAt: Date | null },
    application?: Application,
  ): PublicStoreApp {
    return {
      id: storeApp.publicId,
      applicationId: application?.publicId ?? storeApp.applicationId,
      application: application
        ? { id: application.publicId, name: application.name, iconUrl: application.iconUrl }
        : null,
      storeType: storeApp.storeType,
      externalAppId: storeApp.externalAppId,
      countryCode: storeApp.countryCode,
      storeUrl: storeApp.storeUrl,
      displayName: storeApp.displayName,
      iconUrl: storeApp.iconUrl,
      status: storeApp.status,
      officialRating: storeApp.officialRating == null ? null : Number(storeApp.officialRating),
      officialRatingCount: storeApp.officialRatingCount ?? null,
      officialRatingUpdatedAt: storeApp.officialRatingUpdatedAt ?? null,
      connection: connection
        ? { id: connection.publicId, name: connection.name, status: connection.status }
        : null,
      sync: config
        ? {
            enabled: config.enabled,
            intervalMinutes: config.intervalMinutes,
            nextSyncAt: config.nextSyncAt,
            lastStartedAt: config.lastStartedAt,
            lastSyncedAt: config.lastSyncedAt,
            lastErrorAt: config.lastErrorAt,
            lastErrorCode: config.lastErrorCode,
            lastErrorMessage: config.lastErrorMessage,
          }
        : null,
      reviewCount: Number(review?.count ?? 0),
      lastReviewAt: review?.lastReviewAt ?? null,
      createdAt: storeApp.createdAt,
      updatedAt: storeApp.updatedAt,
    };
  }
}
