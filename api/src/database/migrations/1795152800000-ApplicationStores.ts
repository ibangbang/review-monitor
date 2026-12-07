import { MigrationInterface, QueryRunner } from "typeorm";
import { ulid } from 'ulid';

/**
 * 商店配置从 `applications.store_ids`（JSON 映射）搬到独立表 `application_stores`：
 * 一个应用可以在多个商店上架，各自独立配置（ID / 商店页链接 / 商店里的应用名）。
 */
export class ApplicationStores1795152800000 implements MigrationInterface {
    name = 'ApplicationStores1795152800000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query("CREATE TABLE `application_stores` (" +
            "`id` bigint NOT NULL AUTO_INCREMENT, " +
            "`public_id` char(26) NOT NULL, " +
            "`workspace_id` bigint NOT NULL, " +
            "`application_id` bigint NOT NULL, " +
            "`store_type` varchar(20) NOT NULL, " +
            "`external_app_id` varchar(255) NOT NULL DEFAULT '', " +
            "`display_name` varchar(255) NULL, " +
            "`store_url` varchar(500) NULL, " +
            "`icon_url` varchar(500) NULL, " +
            "`status` varchar(20) NOT NULL DEFAULT 'active', " +
            "`created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), " +
            "`updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), " +
            "PRIMARY KEY (`id`), " +
            "UNIQUE INDEX `IDX_application_stores_public_id` (`public_id`), " +
            "UNIQUE INDEX `IDX_application_stores_app_store` (`application_id`, `store_type`), " +
            "INDEX `IDX_application_stores_workspace_store` (`workspace_id`, `store_type`)" +
            ") ENGINE=InnoDB");

        const rows: { id: string; workspace_id: string; store_ids: unknown }[] = await queryRunner.query(
            "SELECT `id`, `workspace_id`, `store_ids` FROM `applications` WHERE `store_ids` IS NOT NULL",
        );
        for (const row of rows) {
            // mysql2 会把 json 列自动解析成对象，也可能是字符串，两种都要兼容
            let map: Record<string, unknown>;
            try {
                const raw = row.store_ids;
                map = typeof raw === "string" ? (JSON.parse(raw) as Record<string, unknown>) : ((raw ?? {}) as Record<string, unknown>);
            } catch {
                continue;
            }
            for (const [storeType, value] of Object.entries(map ?? {})) {
                if (!/^[a-z][a-z0-9_]{0,31}$/.test(storeType)) continue;
                if (typeof value !== "string" || !value.trim()) continue;
                await queryRunner.query(
                    "INSERT INTO `application_stores` (`public_id`, `workspace_id`, `application_id`, `store_type`, `external_app_id`, `status`) VALUES (?, ?, ?, ?, ?, 'active')",
                    [ulid(), row.workspace_id, row.id, storeType, value.trim()],
                );
            }
        }

        await queryRunner.query("ALTER TABLE `applications` DROP COLUMN `store_ids`");
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query("ALTER TABLE `applications` ADD `store_ids` json NULL");
        const rows: { application_id: string; store_type: string; external_app_id: string }[] =
            await queryRunner.query(
                "SELECT `application_id`, `store_type`, `external_app_id` FROM `application_stores`",
            );
        const byApp = new Map<string, Record<string, string>>();
        for (const row of rows) {
            const map = byApp.get(row.application_id) ?? {};
            map[row.store_type] = row.external_app_id;
            byApp.set(row.application_id, map);
        }
        for (const [applicationId, map] of byApp) {
            await queryRunner.query("UPDATE `applications` SET `store_ids` = ? WHERE `id` = ?", [
                JSON.stringify(map),
                applicationId,
            ]);
        }
        await queryRunner.query("DROP TABLE `application_stores`");
    }

}
