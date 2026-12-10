import { ApiEntity } from "@/common/decorator/api-swagger/api-entity-property.decorator";
import { BaseEntity } from "@/common/global-entity/base-entity.entity";
import { AccountEntity } from "@/module/account/_entities/account.entity";
import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";
import { FINANCIAL_CYCLE_SOURCE } from "../financial-cycle.enum";

/**
 * Ngày bắt đầu riêng của kỳ chi tiêu tháng `month`.
 * Kỳ kết thúc vào ngày trước khi kỳ tháng sau bắt đầu.
 * Tháng không có bản ghi → suy ra từ kỳ đã lưu gần nhất (giữ ngày trong tháng).
 */
@Entity("financial-cycle")
@Index("UQ_financial_cycle_account_month", ["accountId", "month"], {
  unique: true,
})
@ApiEntity()
export class FinancialCycleEntity extends BaseEntity {
  @Column({ type: "int" })
  accountId: number;

  @ManyToOne(() => AccountEntity, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({ name: "accountId" })
  account: AccountEntity;

  /** Kỳ của tháng nào: YYYY-MM */
  @Column({ type: "varchar", length: 7 })
  month: string;

  /** Ngày bắt đầu thực tế: YYYY-MM-DD */
  @Column({ type: "date" })
  startDate: string;

  @Column({
    type: "varchar",
    length: 16,
    default: FINANCIAL_CYCLE_SOURCE.MANUAL,
  })
  source: FINANCIAL_CYCLE_SOURCE;
}
