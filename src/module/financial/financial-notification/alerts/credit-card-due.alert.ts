import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import dayjs from "dayjs";
import { Repository } from "typeorm";
import { FinancialWalletEntity } from "../../financial-wallet/_entities/financial-wallet.entity";
import { FINANCIAL_WALLET_TYPE } from "../../financial-wallet/financial-wallet.enum";
import {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "../financial-notification.enum";
import { FinancialNotificationWriter } from "../financial-notification.writer";
import { money, todayVN } from "../notification.util";
import type { SmartAlert } from "./smart-alert.interface";

const REMIND_DAYS = 3;

/** Thẻ tín dụng còn nợ và sắp tới hạn thanh toán (≤ 3 ngày, giờ VN). */
@Injectable()
export class CreditCardDueAlert implements SmartAlert {
  readonly kind = "creditCard";

  constructor(
    @InjectRepository(FinancialWalletEntity)
    private readonly walletRepository: Repository<FinancialWalletEntity>,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const today = dayjs(todayVN());
    const wallets = await this.walletRepository.find({
      where: {
        type: FINANCIAL_WALLET_TYPE.CREDIT_CARD,
        account: { id: accountId },
      },
    });

    let created = 0;
    for (const wallet of wallets) {
      const dueDay = Number(wallet.dueDay ?? 0);
      const debt = Number(wallet.currentDebt ?? 0);
      if (dueDay < 1 || dueDay > 31 || debt <= 0) continue;

      const dueThisMonth = today.date(Math.min(dueDay, today.daysInMonth()));
      const nextMonth = today.add(1, "month");
      const dueDate = !dueThisMonth.isBefore(today, "day")
        ? dueThisMonth
        : nextMonth.date(Math.min(dueDay, nextMonth.daysInMonth()));
      const days = dueDate.diff(today, "day");
      if (days > REMIND_DAYS) continue;

      const ok = await this.writer.createIfAbsent({
        accountId,
        dedupeKey: `CC_DUE:${wallet.id}:${dueDate.format("YYYY-MM-DD")}`,
        type: FINANCIAL_NOTIFICATION_TYPE.CREDIT_CARD_DUE,
        level:
          days === 0
            ? FINANCIAL_NOTIFICATION_LEVEL.CRITICAL
            : FINANCIAL_NOTIFICATION_LEVEL.WARNING,
        title:
          days === 0
            ? `Hôm nay đến hạn thanh toán thẻ ${wallet.name}`
            : `Còn ${days} ngày đến hạn thanh toán thẻ ${wallet.name}`,
        message: `Dư nợ ${money(debt)}, hạn thanh toán ${dueDate.format("DD/MM/YYYY")}.`,
        metadata: {
          link: "/financial/wallet",
          walletId: wallet.id,
          dueDate: dueDate.format("YYYY-MM-DD"),
          currentDebt: debt,
          daysUntilDue: days,
        },
      });
      if (ok) created++;
    }
    return created;
  }
}
