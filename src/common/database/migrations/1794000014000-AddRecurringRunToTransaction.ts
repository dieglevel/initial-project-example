import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Chống chạy trùng giao dịch định kỳ: giao dịch tự tạo ghi lại quy tắc
 * (recurringId) và kỳ (recurringRunAt) đã sinh ra nó. Unique index trên cặp
 * này bảo đảm mỗi kỳ của một quy tắc chỉ có tối đa một giao dịch, kể cả khi
 * cron và nút "Chạy khoản đến hạn" chạy cùng lúc.
 *
 * Chỉ thêm cột nullable: an toàn để chạy trước khi deploy code mới.
 */
export class AddRecurringRunToTransaction1794000014000
  implements MigrationInterface
{
  name = "AddRecurringRunToTransaction1794000014000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "financial-transaction" ADD "recurringId" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial-transaction" ADD "recurringRunAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial-transaction" ADD CONSTRAINT "FK_financial-transaction_recurring" FOREIGN KEY ("recurringId") REFERENCES "financial-recurring"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_financial-transaction_recurring_run" ON "financial-transaction" ("recurringId", "recurringRunAt") WHERE "recurringId" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."UQ_financial-transaction_recurring_run"`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial-transaction" DROP CONSTRAINT "FK_financial-transaction_recurring"`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial-transaction" DROP COLUMN "recurringRunAt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial-transaction" DROP COLUMN "recurringId"`,
    );
  }
}
