import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Spending cycles now live in "financial-cycle" (per-month start date,
 * months without one are inferred from the nearest stored cycle), so the
 * fixed day-of-month setting is no longer used.
 *
 * Run only AFTER deploying code that no longer maps the column: older builds
 * still select "cycleStartDate" and would fail once it is dropped.
 */
export class DropSettingCycleStartDate1794000010000
  implements MigrationInterface
{
  name = "DropSettingCycleStartDate1794000010000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "financial-setting" DROP COLUMN IF EXISTS "cycleStartDate"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "financial-setting" ADD COLUMN IF NOT EXISTS "cycleStartDate" integer NOT NULL DEFAULT 1`,
    );
  }
}
