import { MigrationInterface, QueryRunner } from "typeorm";

const NEW_TYPES = [
  "pending_transaction",
  "uncategorized_transaction",
  "goal",
  "debt_due",
  "recurring_due",
  "cycle_suggestion",
  "cycle_summary",
];

/**
 * Notification types for the new smart alerts: stale pending transactions,
 * uncategorized expenses, goals, debts due, upcoming recurring transactions,
 * cycle start suggestion and end-of-cycle summary.
 *
 * Run BEFORE deploying code that writes them (adding enum values is safe for
 * older builds).
 */
export class AddSmartAlertNotificationTypes1794000013000
  implements MigrationInterface
{
  name = "AddSmartAlertNotificationTypes1794000013000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const type of NEW_TYPES) {
      await queryRunner.query(
        `ALTER TYPE "financial-notification_type_enum" ADD VALUE IF NOT EXISTS '${type}'`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres cannot drop an enum value: rebuild the type without them.
    await queryRunner.query(
      `DELETE FROM "financial-notification" WHERE "type"::text = ANY($1)`,
      [NEW_TYPES],
    );
    await queryRunner.query(
      `ALTER TYPE "financial-notification_type_enum" RENAME TO "financial-notification_type_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "financial-notification_type_enum" AS ENUM ('budget_alert', 'credit_card_due', 'balance_mismatch', 'system')`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial-notification" ALTER COLUMN "type" TYPE "financial-notification_type_enum" USING "type"::text::"financial-notification_type_enum"`,
    );
    await queryRunner.query(`DROP TYPE "financial-notification_type_enum_old"`);
  }
}
