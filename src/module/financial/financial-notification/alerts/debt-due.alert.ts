import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, IsNull, Not, Repository } from "typeorm";
import { FinancialDebtEntity } from "../../financial-debt/_entities/financial-debt.entity";
import {
  FINANCIAL_DEBT_DIRECTION_ENUM,
  FINANCIAL_DEBT_STATUS_ENUM,
} from "../../financial-debt/financial-debt.enum";
import {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "../financial-notification.enum";
import { FinancialNotificationWriter } from "../financial-notification.writer";
import { daysFromToday, ddmmyyyy, money } from "../notification.util";
import type { SmartAlert } from "./smart-alert.interface";

const REMIND_DAYS = 3;

/**
 * Khoản nợ còn dư nợ và có hạn: nhắc khi còn ≤ 3 ngày, báo một lần khi quá hạn.
 * OUTGOING = mình nợ người khác (phải trả); INCOMING = người khác nợ mình (phải thu).
 */
@Injectable()
export class DebtDueAlert implements SmartAlert {
  readonly kind = "debt";

  constructor(
    @InjectRepository(FinancialDebtEntity)
    private readonly debtRepository: Repository<FinancialDebtEntity>,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const debts = await this.debtRepository.find({
      where: {
        accountId,
        status: In([
          FINANCIAL_DEBT_STATUS_ENUM.ACTIVE,
          FINANCIAL_DEBT_STATUS_ENUM.PENDING,
        ]),
        dueDate: Not(IsNull()),
      },
    });

    let created = 0;
    for (const debt of debts) {
      const outstanding = Number(debt.outstandingAmount);
      if (!debt.dueDate || !(outstanding > 0)) continue;

      const days = daysFromToday(debt.dueDate);
      if (days > REMIND_DAYS) continue;

      const owe = debt.direction === FINANCIAL_DEBT_DIRECTION_ENUM.OUTGOING;
      const action = owe ? "trả nợ" : "thu nợ";
      const overdue = days < 0;
      const title = overdue
        ? `Quá hạn ${action}: ${debt.name}`
        : days === 0
          ? `Hôm nay đến hạn ${action}: ${debt.name}`
          : `Còn ${days} ngày đến hạn ${action}: ${debt.name}`;
      const message = owe
        ? `Còn nợ ${debt.namePerson} ${money(outstanding)}, hạn ${ddmmyyyy(debt.dueDate)}.`
        : `${debt.namePerson} còn nợ bạn ${money(outstanding)}, hạn ${ddmmyyyy(debt.dueDate)}.`;

      const ok = await this.writer.createIfAbsent({
        accountId,
        dedupeKey: `${overdue ? "DEBT_OVERDUE" : "DEBT_DUE"}:${debt.id}:${debt.dueDate}`,
        type: FINANCIAL_NOTIFICATION_TYPE.DEBT_DUE,
        level:
          days <= 0
            ? FINANCIAL_NOTIFICATION_LEVEL.CRITICAL
            : FINANCIAL_NOTIFICATION_LEVEL.WARNING,
        title,
        message,
        metadata: {
          link: "/financial/debt",
          debtId: debt.id,
          direction: debt.direction,
          outstandingAmount: outstanding,
          dueDate: debt.dueDate,
          daysUntilDue: days,
        },
      });
      if (ok) created++;
    }
    return created;
  }
}
