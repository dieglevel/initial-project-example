import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { FinancialCycleService } from "../../financial-cycle/financial-cycle.service";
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
import { money, period } from "../notification.util";
import type { SmartAlert } from "./smart-alert.interface";

const HOUR_MS = 60 * 60 * 1000;
/** Giao dịch chờ xác nhận lâu hơn mức này thì nhắc */
const PENDING_STALE_HOURS = 24;
/** Đợi một chút sau khi xác nhận rồi mới nhắc gắn danh mục */
const UNCATEGORIZED_GRACE_HOURS = 1;

/**
 * Giao dịch chờ xác nhận quá 1 ngày (thường từ thông báo ngân hàng).
 * Chỉ nhắc lại khi có thêm giao dịch mới bị tồn (khóa theo id lớn nhất).
 */
@Injectable()
export class PendingTransactionAlert implements SmartAlert {
  readonly kind = "pendingTransaction";

  constructor(
    @InjectRepository(FinancialTransactionEntity)
    private readonly transactionRepository: Repository<FinancialTransactionEntity>,
    private readonly cycleService: FinancialCycleService,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const before = new Date(Date.now() - PENDING_STALE_HOURS * HOUR_MS);
    const row = await this.transactionRepository
      .createQueryBuilder("transaction")
      .select("COUNT(*)", "count")
      .addSelect("COALESCE(SUM(transaction.amount), 0)", "total")
      .addSelect("MAX(transaction.id)", "newestId")
      .addSelect(
        "to_char(MIN(transaction.transactionDate), 'YYYY-MM-DD')",
        "oldestDate",
      )
      .where("transaction.accountId = :accountId", { accountId })
      .andWhere("transaction.status = :pending", {
        pending: FINANCIAL_TRANSACTION_STATUS.PENDING,
      })
      .andWhere("transaction.createdAt < :before", { before })
      .getRawOne<{
        count: string;
        total: string;
        newestId: number | null;
        oldestDate: string | null;
      }>();

    const count = Number(row?.count ?? 0);
    if (count === 0 || !row?.newestId) return 0;

    // Kỳ chứa giao dịch chờ cũ nhất: FE mở trang Giao dịch ở kỳ này
    const month = row.oldestDate
      ? (await this.cycleService.getCurrent(accountId, row.oldestDate)).month
      : null;

    const ok = await this.writer.createIfAbsent({
      accountId,
      dedupeKey: `PENDING:${row.newestId}`,
      type: FINANCIAL_NOTIFICATION_TYPE.PENDING_TRANSACTION,
      level: FINANCIAL_NOTIFICATION_LEVEL.WARNING,
      title: `${count} giao dịch đang chờ xác nhận`,
      message: `Có ${count} giao dịch chờ xác nhận quá ${PENDING_STALE_HOURS} giờ, tổng ${money(Number(row.total))}. Xác nhận để số dư ví đúng.`,
      metadata: {
        link: "/financial/transaction",
        status: FINANCIAL_TRANSACTION_STATUS.PENDING,
        month,
        count,
        total: Number(row.total),
        oldestDate: row.oldestDate,
        newestId: Number(row.newestId),
      },
    });
    return ok ? 1 : 0;
  }
}

/**
 * Khoản chi đã xác nhận trong kỳ hiện tại nhưng chưa gắn danh mục: không được
 * tính vào ngân sách nào. Chỉ nhắc lại khi có thêm khoản mới.
 */
@Injectable()
export class UncategorizedTransactionAlert implements SmartAlert {
  readonly kind = "uncategorized";

  constructor(
    @InjectRepository(FinancialTransactionItemEntity)
    private readonly itemRepository: Repository<FinancialTransactionItemEntity>,
    private readonly cycleService: FinancialCycleService,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const cycle = await this.cycleService.getCurrent(accountId);
    const before = new Date(Date.now() - UNCATEGORIZED_GRACE_HOURS * HOUR_MS);
    const row = await this.itemRepository
      .createQueryBuilder("item")
      .innerJoin("item.transaction", "transaction")
      .select("COUNT(*)", "count")
      .addSelect("COALESCE(SUM(item.amount), 0)", "total")
      .addSelect("MAX(item.id)", "newestId")
      .where("transaction.accountId = :accountId", { accountId })
      .andWhere("transaction.type = :expense", {
        expense: FINANCIAL_TRANSACTION_TYPE.EXPENSE,
      })
      .andWhere("transaction.status = :completed", {
        completed: FINANCIAL_TRANSACTION_STATUS.COMPLETED,
      })
      .andWhere("transaction.transactionDate BETWEEN :start AND :end", {
        start: cycle.startDate,
        end: cycle.endDate,
      })
      .andWhere("item.categoryId IS NULL")
      .andWhere("item.createdAt < :before", { before })
      .getRawOne<{ count: string; total: string; newestId: number | null }>();

    const count = Number(row?.count ?? 0);
    if (count === 0 || !row?.newestId) return 0;

    const ok = await this.writer.createIfAbsent({
      accountId,
      dedupeKey: `UNCATEGORIZED:${row.newestId}`,
      type: FINANCIAL_NOTIFICATION_TYPE.UNCATEGORIZED_TRANSACTION,
      level: FINANCIAL_NOTIFICATION_LEVEL.INFO,
      title: `${count} khoản chi chưa có danh mục`,
      message: `${money(Number(row.total))} trong kỳ ${period(cycle.startDate, cycle.endDate)} chưa gắn danh mục nên không được tính vào ngân sách.`,
      metadata: {
        link: "/financial/transaction",
        uncategorized: true,
        month: cycle.month,
        startDate: cycle.startDate,
        endDate: cycle.endDate,
        count,
        total: Number(row.total),
        newestItemId: Number(row.newestId),
      },
    });
    return ok ? 1 : 0;
  }
}
