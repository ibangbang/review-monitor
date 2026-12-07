import { MigrationInterface, QueryRunner } from "typeorm";

export class ApplicationStoreIds1795152600000 implements MigrationInterface {
    name = 'ApplicationStoreIds1795152600000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`applications\` ADD \`app_store_id\` varchar(32) NULL`);
        await queryRunner.query(`ALTER TABLE \`applications\` ADD \`huawei_app_id\` varchar(32) NULL`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`applications\` DROP COLUMN \`huawei_app_id\``);
        await queryRunner.query(`ALTER TABLE \`applications\` DROP COLUMN \`app_store_id\``);
    }

}
