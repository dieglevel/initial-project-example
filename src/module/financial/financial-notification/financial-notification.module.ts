import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { FinancialNotificationEntity } from "./_entities/financial-notification.entity";
import { FinancialNotificationController } from "./financial-notification.controller";
import { FinancialNotificationService } from "./financial-notification.service";
import { FinancialNotificationCron } from "./financial-notification.cron";
import { FinancialNotificationWriter } from "./financial-notification.writer";
import { FinancialSmartAlertsService } from "./financial-smart-alerts.service";
import { BudgetAlert } from "./alerts/budget.alert";
import { CreditCardDueAlert } from "./alerts/credit-card-due.alert";
import { CycleSuggestionAlert, CycleSummaryAlert } from "./alerts/cycle.alert";
import { DebtDueAlert } from "./alerts/debt-due.alert";
import { GoalAlert } from "./alerts/goal.alert";
import { RecurringDueAlert } from "./alerts/recurring-due.alert";
import {
  PendingTransactionAlert,
  UncategorizedTransactionAlert,
} from "./alerts/transaction-hygiene.alert";
import { FinancialCategoryBudgetEntity } from "../financial-category/_entities/financial-category-budget.entity";
import { FinancialDebtEntity } from "../financial-debt/_entities/financial-debt.entity";
import { FinancialGoalEntity } from "../financial-goal/_entities/financial-goal.entity";
import { FinancialRecurringEntity } from "../financial-recurring/_entities/financial-recurring.entity";
import { FinancialTransactionEntity } from "../financial-transaction/_entities/financial-transaction.entity";
import { FinancialTransactionItemEntity } from "../financial-transaction/_entities/financial-transaction-item.entity";
import { FinancialWalletEntity } from "../financial-wallet/_entities/financial-wallet.entity";
import { FinancialCycleModule } from "../financial-cycle/financial-cycle.module";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FinancialNotificationEntity,
      FinancialCategoryBudgetEntity,
      FinancialDebtEntity,
      FinancialGoalEntity,
      FinancialRecurringEntity,
      FinancialTransactionEntity,
      FinancialTransactionItemEntity,
      FinancialWalletEntity,
    ]),
    FinancialCycleModule,
  ],
  controllers: [FinancialNotificationController],
  providers: [
    FinancialNotificationService,
    FinancialNotificationWriter,
    FinancialSmartAlertsService,
    FinancialNotificationCron,
    BudgetAlert,
    CreditCardDueAlert,
    PendingTransactionAlert,
    UncategorizedTransactionAlert,
    GoalAlert,
    DebtDueAlert,
    RecurringDueAlert,
    CycleSuggestionAlert,
    CycleSummaryAlert,
  ],
  exports: [FinancialNotificationService],
})
export class FinancialNotificationModule {}
