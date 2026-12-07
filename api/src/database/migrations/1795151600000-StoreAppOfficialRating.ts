import { MigrationInterface, QueryRunner } from "typeorm";

export class StoreAppOfficialRating1795151600000 implements MigrationInterface {
    name = 'StoreAppOfficialRating1795151600000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`store_apps\` ADD \`official_rating\` decimal(3,2) NULL`);
        await queryRunner.query(`ALTER TABLE \`store_apps\` ADD \`official_rating_count\` int NULL`);
        await queryRunner.query(`ALTER TABLE \`store_apps\` ADD \`official_rating_updated_at\` datetime NULL`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`store_apps\` DROP COLUMN \`official_rating_updated_at\``);
        await queryRunner.query(`ALTER TABLE \`store_apps\` DROP COLUMN \`official_rating_count\``);
        await queryRunner.query(`ALTER TABLE \`store_apps\` DROP COLUMN \`official_rating\``);
    }

}
