import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type StoreType = 'apple' | 'google' | 'huawei' | 'xiaomi' | 'oppo' | 'vivo' | 'mock';
export type ConnectionStatus = 'active' | 'invalid' | 'disabled';
export type StoreAppStatus = 'active' | 'paused' | 'disabled';
export type ApplicationStoreStatus = 'active' | 'disabled';

@Entity('store_connections')
@Index(['workspaceId', 'storeType', 'status'])
export class StoreConnection {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'char', length: 26, unique: true })
  publicId!: string;

  @Column({ type: 'bigint' })
  workspaceId!: string;

  @Column({ type: 'varchar', length: 20 })
  storeType!: StoreType;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'longtext' })
  credentialCiphertext!: string;

  @Column({ type: 'int', default: 1 })
  credentialKeyVersion!: number;

  @Column({ type: 'char', length: 64 })
  credentialFingerprint!: string;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status!: ConnectionStatus;

  @Column({ type: 'datetime', nullable: true })
  lastValidatedAt!: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  lastErrorCode!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastErrorMessage!: string | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}

@Entity('applications')
@Index(['workspaceId', 'status'])
export class Application {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'char', length: 26, unique: true })
  publicId!: string;

  @Column({ type: 'bigint' })
  workspaceId!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  iconUrl!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  bundleId!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  packageName!: string | null;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status!: 'active' | 'archived';

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}

/**
 * 应用在某个市场的上架配置：一个应用可以有多个商店，各自独立配置（ID、商店页链接、商店里的应用名）。
 * 同步策略的 `external_app_id` 由这里推导，策略本身不再要求填 ID。
 */
@Entity('application_stores')
@Index(['applicationId', 'storeType'], { unique: true })
@Index(['workspaceId', 'storeType'])
export class ApplicationStore {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'char', length: 26, unique: true })
  publicId!: string;

  @Column({ type: 'bigint' })
  workspaceId!: string;

  @Column({ type: 'bigint' })
  applicationId!: string;

  @Column({ type: 'varchar', length: 20 })
  storeType!: StoreType;

  /** 该市场里的应用 ID：App Store 数字 ID / Google Play 包名 / 华为 AGC APP ID；空字符串表示还没填 */
  @Column({ type: 'varchar', length: 255, default: '' })
  externalAppId!: string;

  /** 商店里显示的应用名（与工作台内的应用名可以不同） */
  @Column({ type: 'varchar', length: 255, nullable: true })
  displayName!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  storeUrl!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  iconUrl!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status!: ApplicationStoreStatus;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}

@Entity('store_apps')
@Index(['workspaceId', 'applicationId'])
@Index(['workspaceId', 'storeType'])
@Index(['storeType', 'storeConnectionId', 'externalAppId', 'countryCode'], { unique: true })
export class StoreApp {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'char', length: 26, unique: true })
  publicId!: string;

  @Column({ type: 'bigint' })
  workspaceId!: string;

  @Column({ type: 'bigint' })
  applicationId!: string;

  @Column({ type: 'bigint', nullable: true })
  storeConnectionId!: string | null;

  @Column({ type: 'varchar', length: 20 })
  storeType!: StoreType;

  @Column({ type: 'varchar', length: 255 })
  externalAppId!: string;

  @Column({ type: 'char', length: 2, default: 'US' })
  countryCode!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  storeUrl!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  displayName!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  iconUrl!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status!: StoreAppStatus;

  /** 商店公开页展示的评分（非本站样本均值），由 worker 采集时刷新 */
  @Column({ type: 'decimal', precision: 3, scale: 2, nullable: true })
  officialRating!: string | null;

  @Column({ type: 'int', nullable: true })
  officialRatingCount!: number | null;

  @Column({ type: 'datetime', nullable: true })
  officialRatingUpdatedAt!: Date | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}

@Entity('store_sync_configs')
@Index(['storeAppId'], { unique: true })
@Index(['enabled', 'nextSyncAt'])
@Index(['workspaceId', 'enabled'])
export class StoreSyncConfig {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'bigint' })
  workspaceId!: string;

  @Column({ type: 'bigint' })
  storeAppId!: string;

  @Column({ type: 'boolean', default: true })
  enabled!: boolean;

  @Column({ type: 'int', default: 15 })
  intervalMinutes!: number;

  @Column({ type: 'datetime', nullable: true })
  nextSyncAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastStartedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastSyncedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastErrorAt!: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  lastErrorCode!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastErrorMessage!: string | null;

  @Column({ type: 'text', nullable: true })
  cursor!: string | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}
