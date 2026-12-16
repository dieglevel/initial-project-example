import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { FinancialCategoryBudgetEntity } from "../../financial-category/_entities/financial-category-budget.entity";
import { FINANCIAL_CATEGORY_TYPE } from "../../financial-category/financial-category.enum";
import { FinancialCycleService } from "../../financial-cycle/financial-cycle.service";
import type { FinancialCycle_Range_Response } from "../../financial-cycle/dto/financial-cycle.dto";
import { FinancialTransactionItemEntity } from "../../financial-transaction/_entities/financial-transaction-item.entity";
import { FINANCIAL_TRANSACTION_TYPE } from "../../financial-transaction/financial-transaction.enum";
import {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "../financial-notification.enum";
import { FinancialNotificationWriter } from "../financial-notification.writer";
import { money, period } from "../notification.util";
import type { SmartAlert } from "./smart-alert.interface";

const BUDGET_THRESHOLDS = [100, 80] as const;

export interface BudgetUsage {
  categoryId: number;
  categoryName: string;
  budget: number;
  spent: number;
}

/**
 * Ngân sách danh mục của KỲ CHI TIÊU hiện tại (bảng budget theo tháng), báo ở
 * mốc 80% và 100%. "Đã chi" tính giống trang Danh mục.
 */
@Injectable()
export class BudgetAlert implements SmartAlert {
  readonly kind = "budget";

  constructor(
    @InjectRepository(FinancialCategoryBudgetEntity)
    private readonly budgetRepository: Repository<FinancialCategoryBudgetEntity>,
    @InjectRepository(FinancialTransactionItemEntity)
    private readonly itemRepository: Repository<FinancialTransactionItemEntity>,
    private readonly cycleService: FinancialCycleService,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const cycle = await this.cycleService.getCurrent(accountId);
    const usage = await this.getUsage(accountId, cycle);

    let created = 0;
    for (const row of usage) {
      const percentage = (row.spent / row.budget) * 100;
      const threshold = BUDGET_THRESHOLDS.find((t) => percentage >= t);
      if (!threshold) continue;

      const exceeded = threshold === 100;
      const ok = await this.writer.createIfAbsent({
        accountId,
        dedupeKey: `BUDGET:${row.categoryId}:${cycle.month}:${threshold}`,
        type: FINANCIAL_NOTIFICATION_TYPE.BUDGET_ALERT,
        level: exceeded
          ? FINANCIAL_NOTIFICATION_LEVEL.CRITICAL
          : FINANCIAL_NOTIFICATION_LEVEL.WARNING,
        title: exceeded
          ? `Vượt ngân sách: ${row.categoryName}`
          : `Đã dùng ${Math.floor(percentage)}% ngân sách: ${row.categoryName}`,
        message: `Đã chi ${money(row.spent)} / ${money(row.budget)} trong kỳ ${period(cycle.startDate, cycle.endDate)}.`,
        metadata: {
          link: "/financial/category",
          categoryId: row.categoryId,
          month: cycle.month,
          spent: row.spent,
          budget: row.budget,
          percentage: Number(percentage.toFixed(2)),
        },
      });
      if (ok) created++;
    }
    return created;
  }

  /** Danh mục chi có ngân sách > 0 trong kỳ `cycle`, kèm số đã chi. */
  async getUsage(
    accountId: number,
    cycle: FinancialCycle_Range_Response,
  ): Promise<BudgetUsage[]> {
    const budgets = await this.budgetRepository
      .createQueryBuilder("budget")
      .innerJoin("budget.category", "category")
      .select("category.id", "categoryId")
      .addSelect("category.name", "categoryName")
      .addSelect("budget.amount", "amount")
      .where("category.accountId = :accountId", { accountId })
      .andWhere("budget.month = :month", { month: cycle.month })
      .andWhere("budget.amount > 0")
      .andWhere("category.archived = false")
      .andWhere("(category.type = :expense OR category.type IS NULL)", {
        expense: FINANCIAL_CATEGORY_TYPE.EXPENSE,
      })
      .getRawMany<{
        categoryId: number;
        categoryName: string;
        amount: string;
      }>();
    if (budgets.length === 0) return [];

    const spentRows = await this.itemRepository
      .createQueryBuilder("item")
      .innerJoin("item.transaction", "transaction")
      .select("item.categoryId", "categoryId")
      .addSelect("COALESCE(SUM(item.amount), 0)", "spent")
      .where("transaction.accountId = :accountId", { accountId })
      .andWhere("transaction.type = :type", {
        type: FINANCIAL_TRANSACTION_TYPE.EXPENSE,
      })
      .andWhere("transaction.transactionDate BETWEEN :start AND :end", {
        start: cycle.startDate,
        end: cycle.endDate,
      })
      .andWhere("item.categoryId IN (:...ids)", {
        ids: budgets.map((b) => b.categoryId),
      })
      .groupBy("item.categoryId")
      .getRawMany<{ categoryId: number; spent: string }>();
    const spentMap = new Map(
      spentRows.map((row) => [Number(row.categoryId), Number(row.spent)]),
    );

    return budgets.map((row) => ({
      categoryId: Number(row.categoryId),
      categoryName: row.categoryName,
      budget: Number(row.amount),
      spent: spentMap.get(Number(row.categoryId)) ?? 0,
    }));
  }
}
