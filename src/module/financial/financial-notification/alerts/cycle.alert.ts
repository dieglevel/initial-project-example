import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import dayjs from "dayjs";
import { Brackets, Repository } from "typeorm";
import { FinancialCycleService } from "../../financial-cycle/financial-cycle.service";
import { FINANCIAL_CYCLE_SOURCE } from "../../financial-cycle/financial-cycle.enum";
import { addMonths } from "../../financial-setting/cycle.helper";
import { FinancialTransactionEntity } from "../../financial-transaction/_entities/financial-transaction.entity";
import { FinancialTransactionItemEntity } from "../../financial-transaction/_entities/financial-transaction-item.entity";
import {
  FINANCIAL_TRANSACTION_STATUS,
  FINANCIAL_TRANSACTION_TYPE,
} from "../../financial-transaction/financial-transaction.enum";
import {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "../financial-notification.enum";
import { FinancialNotificationWriter } from "../financial-notification.writer";
import { ddmm, money, period, todayVN } from "../notification.util";
import { BudgetAlert } from "./budget.alert";
import type { SmartAlert } from "./smart-alert.interface";

const YMD = "YYYY-MM-DD";
/** Khoản thu trong ngần này ngày gần đây mới được xem là "lương vừa về" */
const SALARY_LOOKBACK_DAYS = 7;
/** Lương tháng trước được tìm trong khoảng [d − 45, d − 20] ngày */
const PREVIOUS_SALARY_WINDOW = [45, 20] as const;
/** Khoản thu phải ≥ 70% lương tháng trước */
const SALARY_RATIO = 0.7;
/** Tổng kết kỳ cũ chỉ tạo trong 7 ngày đầu của kỳ mới */
const SUMMARY_WINDOW_DAYS = 7;

/** Giao dịch không bị lỗi (status có thể null ở dữ liệu cũ) */
const notFailed = new Brackets((qb) =>
  qb
    .where("transaction.status IS NULL")
    .orWhere("transaction.status <> :failed", {
      failed: FINANCIAL_TRANSACTION_STATUS.FAILED,
    }),
);

/**
 * Có vẻ lương vừa về nhưng ngày bắt đầu kỳ chưa khớp: gợi ý đặt ngày bắt đầu
 * kỳ = ngày nhận lương. Chỉ gợi ý cho kỳ chưa được đặt (nguồn DEFAULT).
 *
 * "Lương" = khoản thu lớn nhất trong 7 ngày gần đây, ≥ 70% khoản thu lớn nhất
 * khoảng một tháng trước đó. Kỳ được gợi ý là kỳ có ngày bắt đầu gần ngày đó nhất.
 */
@Injectable()
export class CycleSuggestionAlert implements SmartAlert {
  readonly kind = "cycleSuggestion";

  constructor(
    @InjectRepository(FinancialTransactionEntity)
    private readonly transactionRepository: Repository<FinancialTransactionEntity>,
    private readonly cycleService: FinancialCycleService,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const today = todayVN();
    const salary = await this.largestIncome(
      accountId,
      dayjs(today)
        .subtract(SALARY_LOOKBACK_DAYS - 1, "day")
        .format(YMD),
      today,
    );
    if (!salary) return 0;

    const d = salary.date;
    const previous = await this.largestIncome(
      accountId,
      dayjs(d).subtract(PREVIOUS_SALARY_WINDOW[0], "day").format(YMD),
      dayjs(d).subtract(PREVIOUS_SALARY_WINDOW[1], "day").format(YMD),
    );
    if (!previous || salary.amount < previous.amount * SALARY_RATIO) return 0;

    // Kỳ chứa ngày nhận lương, và kỳ kế tiếp: chọn kỳ bắt đầu gần ngày đó hơn
    const containing = await this.cycleService.getCurrent(accountId, d);
    const following = await this.cycleService.getRange(
      accountId,
      addMonths(containing.month, 1),
    );
    const distance = (start: string) =>
      Math.abs(dayjs(start).diff(dayjs(d), "day"));
    const target =
      distance(containing.startDate) <= distance(following.startDate)
        ? containing
        : following;

    if (target.startDate === d) return 0;
    if (target.source !== FINANCIAL_CYCLE_SOURCE.DEFAULT) return 0;

    const monthLabel = dayjs(`${target.month}-01`).format("MM/YYYY");
    const ok = await this.writer.createIfAbsent({
      accountId,
      dedupeKey: `CYCLE_SUGGEST:${target.month}:${d}`,
      type: FINANCIAL_NOTIFICATION_TYPE.CYCLE_SUGGESTION,
      level: FINANCIAL_NOTIFICATION_LEVEL.INFO,
      title: `Lương về ngày ${ddmm(d)}? Đặt kỳ ${monthLabel} bắt đầu từ ngày này`,
      message: `Có khoản thu ${money(salary.amount)}${salary.description ? ` (${salary.description})` : ""}. Kỳ ${monthLabel} hiện bắt đầu ${ddmm(target.startDate)}.`,
      metadata: {
        link: "/financial/setting",
        month: target.month,
        suggestedStartDate: d,
        currentStartDate: target.startDate,
        transactionId: salary.id,
        amount: salary.amount,
      },
    });
    return ok ? 1 : 0;
  }

  private async largestIncome(accountId: number, from: string, to: string) {
    const row = await this.transactionRepository
      .createQueryBuilder("transaction")
      .select("transaction.id", "id")
      .addSelect("transaction.amount", "amount")
      .addSelect("transaction.description", "description")
      .addSelect("to_char(transaction.transactionDate, 'YYYY-MM-DD')", "date")
      .where("transaction.accountId = :accountId", { accountId })
      .andWhere("transaction.type = :income", {
        income: FINANCIAL_TRANSACTION_TYPE.INCOME,
      })
      .andWhere(notFailed)
      .andWhere("transaction.transactionDate BETWEEN :from AND :to", {
        from,
        to,
      })
      .orderBy("transaction.amount", "DESC")
      .addOrderBy("transaction.id", "DESC")
      .limit(1)
      .getRawOne<{
        id: number;
        amount: string;
        description: string | null;
        date: string;
      }>();
    if (!row || !(Number(row.amount) > 0)) return null;
    return {
      id: Number(row.id),
      amount: Number(row.amount),
      description: row.description,
      date: row.date,
    };
  }
}

/** Kỳ trước vừa kết thúc: tổng thu, chi, dư, danh mục chi nhiều nhất, số danh mục vượt ngân sách. */
@Injectable()
export class CycleSummaryAlert implements SmartAlert {
  readonly kind = "cycleSummary";

  constructor(
    @InjectRepository(FinancialTransactionEntity)
    private readonly transactionRepository: Repository<FinancialTransactionEntity>,
    @InjectRepository(FinancialTransactionItemEntity)
    private readonly itemRepository: Repository<FinancialTransactionItemEntity>,
    private readonly cycleService: FinancialCycleService,
    private readonly budgetAlert: BudgetAlert,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const current = await this.cycleService.getCurrent(accountId);
    const daysIntoCycle = dayjs(todayVN()).diff(
      dayjs(current.startDate),
      "day",
    );
    if (daysIntoCycle >= SUMMARY_WINDOW_DAYS) return 0;

    const cycle = await this.cycleService.getRange(
      accountId,
      addMonths(current.month, -1),
    );

    const totals = await this.transactionRepository
      .createQueryBuilder("transaction")
      .select("transaction.type", "type")
      .addSelect("COALESCE(SUM(transaction.amount), 0)", "total")
      .where("transaction.accountId = :accountId", { accountId })
      .andWhere("transaction.type IN (:...types)", {
        types: [
          FINANCIAL_TRANSACTION_TYPE.INCOME,
          FINANCIAL_TRANSACTION_TYPE.EXPENSE,
        ],
      })
      .andWhere(notFailed)
      .andWhere("transaction.transactionDate BETWEEN :start AND :end", {
        start: cycle.startDate,
        end: cycle.endDate,
      })
      .groupBy("transaction.type")
      .getRawMany<{ type: FINANCIAL_TRANSACTION_TYPE; total: string }>();
    const totalOf = (type: FINANCIAL_TRANSACTION_TYPE) =>
      Number(totals.find((row) => row.type === type)?.total ?? 0);
    const income = totalOf(FINANCIAL_TRANSACTION_TYPE.INCOME);
    const expense = totalOf(FINANCIAL_TRANSACTION_TYPE.EXPENSE);
    if (income === 0 && expense === 0) return 0;

    const top = await this.itemRepository
      .createQueryBuilder("item")
      .innerJoin("item.transaction", "transaction")
      .innerJoin("item.category", "category")
      .select("category.id", "id")
      .addSelect("category.name", "name")
      .addSelect("SUM(item.amount)", "amount")
      .where("transaction.accountId = :accountId", { accountId })
      .andWhere("transaction.type = :expense", {
        expense: FINANCIAL_TRANSACTION_TYPE.EXPENSE,
      })
      .andWhere(notFailed)
      .andWhere("transaction.transactionDate BETWEEN :start AND :end", {
        start: cycle.startDate,
        end: cycle.endDate,
      })
      .groupBy("category.id")
      .addGroupBy("category.name")
      .orderBy("SUM(item.amount)", "DESC")
      .limit(1)
      .getRawOne<{ id: number; name: string; amount: string }>();

    const overBudget = (await this.budgetAlert.getUsage(accountId, cycle))
      .filter((row) => row.spent >= row.budget)
      .map((row) => row.categoryName);

    const net = income - expense;
    const parts = [
      `Thu ${money(income)}, chi ${money(expense)}, ${net >= 0 ? "dư" : "thâm hụt"} ${money(Math.abs(net))}.`,
    ];
    if (top)
      parts.push(`Chi nhiều nhất: ${top.name} ${money(Number(top.amount))}.`);
    if (overBudget.length) {
      parts.push(`${overBudget.length} danh mục vượt ngân sách.`);
    }

    const ok = await this.writer.createIfAbsent({
      accountId,
      dedupeKey: `CYCLE_SUMMARY:${cycle.month}`,
      type: FINANCIAL_NOTIFICATION_TYPE.CYCLE_SUMMARY,
      level:
        net < 0
          ? FINANCIAL_NOTIFICATION_LEVEL.WARNING
          : FINANCIAL_NOTIFICATION_LEVEL.INFO,
      title: `Tổng kết kỳ ${period(cycle.startDate, cycle.endDate)}`,
      message: parts.join(" "),
      metadata: {
        link: "/financial/category",
        month: cycle.month,
        startDate: cycle.startDate,
        endDate: cycle.endDate,
        income,
        expense,
        net,
        topCategory: top
          ? { id: Number(top.id), name: top.name, amount: Number(top.amount) }
          : null,
        overBudgetCategories: overBudget,
      },
    });
    return ok ? 1 : 0;
  }
}
