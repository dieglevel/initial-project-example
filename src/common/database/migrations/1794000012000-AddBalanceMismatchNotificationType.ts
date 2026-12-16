import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * New notification type: the balance a bank notification reports (VietinBank
 * "SDC") does not match the wallet balance in the app.
 *
 * Run BEFORE deploying code that writes "balance_mismatch": older builds never
 * write it, so adding the value first is safe.
 */
export class AddBalanceMismatchNotificationType1794000012000
  implements MigrationInterface
{
  name = "AddBalanceMismatchNotificationType1794000012000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "financial-notification_type_enum" ADD VALUE IF NOT EXISTS 'balance_mismatch'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres cannot drop an enum value: rebuild the type without it.
    await queryRunner.query(
      `DELETE FROM "financial-notification" WHERE "type" = 'balance_mismatch'`,
    );
    await queryRunner.query(
      `ALTER TYPE "financial-notification_type_enum" RENAME TO "financial-notification_type_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "financial-notification_type_enum" AS ENUM ('budget_alert', 'credit_card_due', 'system')`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial-notification" ALTER COLUMN "type" TYPE "financial-notification_type_enum" USING "type"::text::"financial-notification_type_enum"`,
    );
    await queryRunner.query(`DROP TYPE "financial-notification_type_enum_old"`);
  }
}
