import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { LessThan, Repository } from "typeorm";
import type { JwtPayload } from "@/module/auth/payload.type";
import { FinancialNotificationEntity } from "./_entities/financial-notification.entity";
import {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "./financial-notification.enum";
import { FinancialNotificationWriter } from "./financial-notification.writer";
import { money, todayVN } from "./notification.util";
import { FinancialWalletEntity } from "../financial-wallet/_entities/financial-wallet.entity";
import { FINANCIAL_WALLET_TYPE } from "../financial-wallet/financial-wallet.enum";
import { FinancialTransactionEntity } from "../financial-transaction/_entities/financial-transaction.entity";
import {
  FINANCIAL_TRANSACTION_STATUS,
  FINANCIAL_TRANSACTION_TYPE,
} from "../financial-transaction/financial-transaction.enum";
import type {
  FinancialNotification_List_Request,
  FinancialNotification_List_Response,
} from "./dto/list.dto";

/** Lệch dưới mức này (đ) coi như khớp: số tiền lưu decimal(10,2) */
const BALANCE_TOLERANCE = 1;
const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 50;

export interface BankBalanceCheckInput {
  walletId: number;
  /** Số dư ngân hàng báo sau giao dịch (VietinBank: "SDC") */
  bankBalance: number;
  /** Giao dịch PENDING vừa tạo từ thông báo này: chỉ tính các giao dịch chờ có id ≤ nó */
  transactionId?: number;
  /** Bản ghi financial-record của thông báo, để lần lại khi cần */
  recordId?: number;
}

export interface BankBalanceCheckResult {
  status: "MATCHED" | "MISMATCH" | "SKIPPED";
  /** Số dư app + giao dịch chờ xác nhận */
  expectedBalance?: number;
  /** bankBalance − expectedBalance */
  difference?: number;
  notified?: boolean;
}

@Injectable()
export class FinancialNotificationService {
  constructor(
    @InjectRepository(FinancialNotificationEntity)
    private readonly notificationRepository: Repository<FinancialNotificationEntity>,
    @InjectRepository(FinancialWalletEntity)
    private readonly walletRepository: Repository<FinancialWalletEntity>,
    @InjectRepository(FinancialTransactionEntity)
    private readonly transactionRepository: Repository<FinancialTransactionEntity>,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  // ------------------------------------------------------------ inbox (user)

  /** Thông báo mới nhất trước, phân trang bằng `beforeId`. */
  async list(
    query: FinancialNotification_List_Request,
    user: JwtPayload,
  ): Promise<FinancialNotification_List_Response> {
    const limit = Math.min(
      Math.max(Number(query.limit) || DEFAULT_LIST_LIMIT, 1),
      MAX_LIST_LIMIT,
    );
    const items = await this.notificationRepository.find({
      where: {
        account: { id: user.sub },
        ...(query.beforeId ? { id: LessThan(Number(query.beforeId)) } : {}),
        ...(query.unreadOnly ? { isRead: false } : {}),
      },
      order: { id: "DESC" },
      take: limit + 1,
    });
    return {
      items: items.slice(0, limit),
      hasMore: items.length > limit,
      unreadCount: await this.countUnread(user),
    };
  }

  async getUnread(user: JwtPayload): Promise<FinancialNotificationEntity[]> {
    return this.notificationRepository.find({
      where: { account: { id: user.sub }, isRead: false },
      order: { id: "DESC" },
    });
  }

  countUnread(user: JwtPayload): Promise<number> {
    return this.notificationRepository.count({
      where: { account: { id: user.sub }, isRead: false },
    });
  }

  async markAsRead(id: number, user: JwtPayload): Promise<{ message: string }> {
    const result = await this.notificationRepository.update(
      { id, account: { id: user.sub } },
      { isRead: true },
    );
    if (!result.affected) throw new NotFoundException("Notification not found");
    return { message: "Notification marked as read" };
  }

  async markAllAsRead(user: JwtPayload): Promise<{ updated: number }> {
    const result = await this.notificationRepository.update(
      { account: { id: user.sub }, isRead: false },
      { isRead: true },
    );
    return { updated: result.affected ?? 0 };
  }

  async remove(id: number, user: JwtPayload): Promise<boolean> {
    // Xóa mềm: giữ dedupeKey để cron không tạo lại đúng thông báo vừa xóa
    const result = await this.notificationRepository.softDelete({
      id,
      account: { id: user.sub },
    });
    if (!result.affected) throw new NotFoundException("Notification not found");
    return true;
  }

  // ------------------------------------------------- bank balance (SDC) check

  /**
   * So số dư ngân hàng báo (SDC) với số dư ví trong app.
   *
   * Số dư ví chỉ đổi khi giao dịch COMPLETED, còn giao dịch tạo từ thông báo
   * ngân hàng là PENDING, nên số dư dự kiến = số dư ví + các giao dịch PENDING
   * của ví (tới giao dịch của thông báo này). Lệch thì tạo thông báo; cùng một
   * mức lệch chỉ báo một lần mỗi ngày.
   */
  async checkBankBalance(
    input: BankBalanceCheckInput,
  ): Promise<BankBalanceCheckResult> {
    const wallet = await this.walletRepository.findOne({
      where: { id: input.walletId },
      relations: { account: true },
    });
    // Thẻ tín dụng theo dõi dư nợ, không so với số dư tài khoản
    if (!wallet?.account || wallet.type === FINANCIAL_WALLET_TYPE.CREDIT_CARD) {
      return { status: "SKIPPED" };
    }

    const pendingQuery = this.transactionRepository
      .createQueryBuilder("transaction")
      .select(
        `COALESCE(SUM(CASE
          WHEN transaction.type IN (:...plusTypes) THEN transaction.amount
          WHEN transaction.type IN (:...minusTypes) THEN -transaction.amount
          ELSE 0 END), 0)`,
        "net",
      )
      .addSelect("COUNT(*)", "count")
      .where("transaction.walletId = :walletId", { walletId: wallet.id })
      .andWhere("transaction.status = :pending", {
        pending: FINANCIAL_TRANSACTION_STATUS.PENDING,
      })
      .setParameters({
        // Giống cách cộng/trừ số dư khi giao dịch chuyển sang COMPLETED
        plusTypes: [
          FINANCIAL_TRANSACTION_TYPE.INCOME,
          FINANCIAL_TRANSACTION_TYPE.REFUND,
          FINANCIAL_TRANSACTION_TYPE.ADJUSTMENT,
        ],
        minusTypes: [
          FINANCIAL_TRANSACTION_TYPE.EXPENSE,
          FINANCIAL_TRANSACTION_TYPE.TRANSFER,
        ],
      });
    if (input.transactionId) {
      pendingQuery.andWhere("transaction.id <= :upToId", {
        upToId: input.transactionId,
      });
    }
    const pending = await pendingQuery.getRawOne<{
      net: string;
      count: string;
    }>();

    const appBalance = Number(wallet.balance);
    const pendingNet = Number(pending?.net ?? 0);
    const pendingCount = Number(pending?.count ?? 0);
    const expectedBalance = appBalance + pendingNet;
    const difference = input.bankBalance - expectedBalance;

    if (Math.abs(difference) < BALANCE_TOLERANCE) {
      return { status: "MATCHED", expectedBalance, difference: 0 };
    }

    const sign = difference > 0 ? "+" : "−";
    const pendingNote =
      pendingCount > 0
        ? ` (gồm ${pendingCount} giao dịch chờ xác nhận ${pendingNet >= 0 ? "+" : "−"}${money(Math.abs(pendingNet))})`
        : "";
    const notified = await this.writer.createIfAbsent({
      accountId: wallet.account.id,
      dedupeKey: `BALANCE:${wallet.id}:${todayVN()}:${Math.round(difference)}`,
      type: FINANCIAL_NOTIFICATION_TYPE.BALANCE_MISMATCH,
      level: FINANCIAL_NOTIFICATION_LEVEL.WARNING,
      title: `Số dư ví ${wallet.name} lệch ${sign}${money(Math.abs(difference))} so với ngân hàng`,
      message: `Ngân hàng báo ${money(input.bankBalance)}, app tính ${money(expectedBalance)}${pendingNote}.`,
      metadata: {
        link: "/financial/wallet",
        walletId: wallet.id,
        bankBalance: input.bankBalance,
        appBalance,
        pendingAmount: pendingNet,
        pendingCount,
        expectedBalance,
        difference,
        transactionId: input.transactionId ?? null,
        recordId: input.recordId ?? null,
      },
    });

    return { status: "MISMATCH", expectedBalance, difference, notified };
  }
}
