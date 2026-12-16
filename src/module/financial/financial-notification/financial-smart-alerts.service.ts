import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import type { JwtPayload } from "@/module/auth/payload.type";
import { FinancialDebtEntity } from "../financial-debt/_entities/financial-debt.entity";
import { FinancialGoalEntity } from "../financial-goal/_entities/financial-goal.entity";
import { FinancialWalletEntity } from "../financial-wallet/_entities/financial-wallet.entity";
import { BudgetAlert } from "./alerts/budget.alert";
import { CreditCardDueAlert } from "./alerts/credit-card-due.alert";
import { CycleSuggestionAlert, CycleSummaryAlert } from "./alerts/cycle.alert";
import { DebtDueAlert } from "./alerts/debt-due.alert";
import { GoalAlert } from "./alerts/goal.alert";
import { RecurringDueAlert } from "./alerts/recurring-due.alert";
import type { SmartAlert } from "./alerts/smart-alert.interface";
import {
  PendingTransactionAlert,
  UncategorizedTransactionAlert,
} from "./alerts/transaction-hygiene.alert";
import type { FinancialNotification_RunSmartAlerts_Response } from "./dto/run-smart-alerts.dto";

/**
 * Chạy mọi loại cảnh báo tự động (cron mỗi giờ 07–22 giờ VN, hoặc
 * `POST /run-smart-alerts`). Mỗi loại / mỗi tài khoản chạy độc lập: một chỗ
 * lỗi chỉ được ghi log, không làm hỏng phần còn lại.
 */
@Injectable()
export class FinancialSmartAlertsService {
  private readonly logger = new Logger(FinancialSmartAlertsService.name);
  private readonly alerts: SmartAlert[];

  constructor(
    budget: BudgetAlert,
    creditCard: CreditCardDueAlert,
    pending: PendingTransactionAlert,
    uncategorized: UncategorizedTransactionAlert,
    goal: GoalAlert,
    debt: DebtDueAlert,
    recurring: RecurringDueAlert,
    cycleSuggestion: CycleSuggestionAlert,
    cycleSummary: CycleSummaryAlert,
    @InjectRepository(FinancialWalletEntity)
    private readonly walletRepository: Repository<FinancialWalletEntity>,
    @InjectRepository(FinancialGoalEntity)
    private readonly goalRepository: Repository<FinancialGoalEntity>,
    @InjectRepository(FinancialDebtEntity)
    private readonly debtRepository: Repository<FinancialDebtEntity>,
  ) {
    this.alerts = [
      budget,
      creditCard,
      pending,
      uncategorized,
      goal,
      debt,
      recurring,
      cycleSuggestion,
      cycleSummary,
    ];
  }

  runForAccount(
    user: JwtPayload,
  ): Promise<FinancialNotification_RunSmartAlerts_Response> {
    return this.run([user.sub]);
  }

  async runForAllAccounts(): Promise<FinancialNotification_RunSmartAlerts_Response> {
    return this.run(await this.accountsToCheck());
  }

  private async run(
    accountIds: number[],
  ): Promise<FinancialNotification_RunSmartAlerts_Response> {
    const created: Record<string, number> = Object.fromEntries(
      this.alerts.map((alert) => [alert.kind, 0]),
    );
    let failed = 0;

    for (const accountId of accountIds) {
      for (const alert of this.alerts) {
        try {
          created[alert.kind] += await alert.run(accountId);
        } catch (error) {
          failed++;
          this.logger.error(
            `Smart alert "${alert.kind}" failed for account ${accountId}`,
            error instanceof Error ? error.stack : error,
          );
        }
      }
    }

    const total = Object.values(created).reduce((sum, n) => sum + n, 0);
    return { created, total, failed };
  }

  /** Tài khoản có dữ liệu tài chính: ví, mục tiêu hoặc khoản nợ. */
  private async accountsToCheck(): Promise<number[]> {
    const distinct = (repository: Repository<{ id: number }>, alias: string) =>
      repository
        .createQueryBuilder(alias)
        .select(`DISTINCT ${alias}.accountId`, "accountId")
        .getRawMany<{ accountId: number }>();
    const rows = await Promise.all([
      distinct(this.walletRepository, "wallet"),
      distinct(this.goalRepository, "goal"),
      distinct(this.debtRepository, "debt"),
    ]);
    return [...new Set(rows.flat().map((row) => Number(row.accountId)))].filter(
      Boolean,
    );
  }
}
