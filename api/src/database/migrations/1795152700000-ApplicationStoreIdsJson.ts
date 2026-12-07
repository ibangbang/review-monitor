import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * 商店应用 ID 从固定列改成按市场的映射（JSON），新增市场不再需要改表。
 * 旧值迁移：apple ← app_store_id，google ← package_name，huawei ← huawei_app_id。
 */
export class ApplicationStoreIdsJson1795152700000 implements MigrationInterface {
    name = 'ApplicationStoreIdsJson1795152700000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`applications\` ADD \`store_ids\` json NULL`);
        await queryRunner.query(
            "UPDATE `applications` SET `store_ids` = JSON_MERGE_PATCH(" +
                "'{}'," +
                "IF(`app_store_id` IS NOT NULL AND `app_store_id` <> '', JSON_OBJECT('apple', `app_store_id`), JSON_OBJECT())," +
                "IF(`package_name` IS NOT NULL AND `package_name` <> '', JSON_OBJECT('google', `package_name`), JSON_OBJECT())," +
                "IF(`huawei_app_id` IS NOT NULL AND `huawei_app_id` <> '', JSON_OBJECT('huawei', `huawei_app_id`), JSON_OBJECT())" +
            ")",
        );
        await queryRunner.query(`ALTER TABLE \`applications\` DROP COLUMN \`app_store_id\``);
        await queryRunner.query(`ALTER TABLE \`applications\` DROP COLUMN \`huawei_app_id\``);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`applications\` ADD \`app_store_id\` varchar(32) NULL`);
        await queryRunner.query(`ALTER TABLE \`applications\` ADD \`huawei_app_id\` varchar(32) NULL`);
        await queryRunner.query(
            "UPDATE `applications` SET `app_store_id` = JSON_UNQUOTE(JSON_EXTRACT(`store_ids`, '$.apple'))," +
                " `huawei_app_id` = JSON_UNQUOTE(JSON_EXTRACT(`store_ids`, '$.huawei'))",
        );
        await queryRunner.query(`ALTER TABLE \`applications\` DROP COLUMN \`store_ids\``);
    }

}
