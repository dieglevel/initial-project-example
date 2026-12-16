import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { FinancialRecurringEntity } from "../../financial-recurring/_entities/financial-recurring.entity";
import {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "../financial-notification.enum";
import { FinancialNotificationWriter } from "../financial-notification.writer";
import { dateVN, daysFromToday, money } from "../notification.util";
import type { SmartAlert } from "./smart-alert.interface";

/**
 * Giao dịch định kỳ đến lượt hôm nay hoặc ngày mai (giờ VN).
 * - Tự tạo giao dịch: báo trước (info).
 * - Chỉ nhắc / không tự tạo: nhắc thanh toán hoặc ghi lại (warning).
 */
@Injectable()
export class RecurringDueAlert implements SmartAlert {
  readonly kind = "recurring";

  constructor(
    @InjectRepository(FinancialRecurringEntity)
    private readonly recurringRepository: Repository<FinancialRecurringEntity>,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const rules = await this.recurringRepository.find({
      where: { isActive: true, account: { id: accountId } },
    });

    let created = 0;
    for (const rule of rules) {
      if (!rule.nextRunAt) continue;
      const runDate = dateVN(rule.nextRunAt);
      const days = daysFromToday(runDate);
      if (days < 0 || days > 1) continue;

      const when = days === 0 ? "Hôm nay" : "Ngày mai";
      const income = rule.transactionType === "income";
      const auto = rule.isAutoCreate && !rule.reminderOnly;
      const amount = Number(rule.amount);

      const ok = await this.writer.createIfAbsent({
        accountId,
        dedupeKey: `RECURRING:${rule.id}:${runDate}`,
        type: FINANCIAL_NOTIFICATION_TYPE.RECURRING_DUE,
        level: auto
          ? FINANCIAL_NOTIFICATION_LEVEL.INFO
          : FINANCIAL_NOTIFICATION_LEVEL.WARNING,
        title: auto
          ? `${when} tự tạo giao dịch: ${rule.name}`
          : `${when} cần ${income ? "nhận" : "thanh toán"}: ${rule.name}`,
        message: auto
          ? `${income ? "Thu" : "Chi"} ${money(amount)} sẽ được ghi tự động.`
          : `${income ? "Thu" : "Chi"} ${money(amount)}. Nhớ ghi lại giao dịch sau khi ${income ? "nhận" : "thanh toán"}.`,
        metadata: {
          link: "/financial/recurring",
          recurringId: rule.id,
          runDate,
          amount,
          transactionType: rule.transactionType,
          isAutoCreate: auto,
        },
      });
      if (ok) created++;
    }
    return created;
  }
}
