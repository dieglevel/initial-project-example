import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, LessThanOrEqual, Repository } from "typeorm";
import dayjs from "dayjs";
import type { JwtPayload } from "@/module/auth/payload.type";
import { FinancialRecurringEntity } from "./_entities/financial-recurring.entity";
import { FINANCIAL_RECURRING_FREQUENCY } from "./financial-recurring.enum";
import type { FinancialRecurring_RunDue_Response } from "./dto/run-due.dto";
import type {
  FinancialRecurring_Create_Request,
  FinancialRecurring_Update_Request,
} from "./dto/upsert.dto";
import { FinancialTransactionService } from "../financial-transaction/financial-transaction.service";
import { FINANCIAL_TRANSACTION_TYPE } from "../financial-transaction/financial-transaction.enum";
import { FinancialWalletEntity } from "../financial-wallet/_entities/financial-wallet.entity";
import { FinancialCategoryEntity } from "../financial-category/_entities/financial-category.entity";
import { FINANCIAL_CATEGORY_TYPE } from "../financial-category/financial-category.enum";

/**
 * Giao dịch định kỳ. Mọi thao tác đều giới hạn trong tài khoản đang đăng nhập.
 *
 * Cron mỗi giờ (`processDue`): quy tắc đang bật có `nextRunAt` đã tới
 * - tự tạo (isAutoCreate && !reminderOnly): tạo giao dịch rồi dời lịch;
 * - chỉ nhắc / thủ công: chỉ dời lịch (đã có thông báo `recurring_due` nhắc trước).
 */
@Injectable()
export class FinancialRecurringService {
  constructor(
    @InjectRepository(FinancialRecurringEntity)
    private readonly recurringRepository: Repository<FinancialRecurringEntity>,
    @InjectRepository(FinancialWalletEntity)
    private readonly walletRepository: Repository<FinancialWalletEntity>,
    @InjectRepository(FinancialCategoryEntity)
    private readonly categoryRepository: Repository<FinancialCategoryEntity>,
    private readonly transactionService: FinancialTransactionService,
  ) {}

  // ------------------------------------------------------------------ CRUD

  /** Quy tắc của tài khoản, sắp tới trước. */
  list(user: JwtPayload): Promise<FinancialRecurringEntity[]> {
    return this.recurringRepository.find({
      where: { account: { id: user.sub } },
      relations: { wallet: true, category: true },
      order: { nextRunAt: "ASC", id: "ASC" },
    });
  }

  async create(
    dto: FinancialRecurring_Create_Request,
    user: JwtPayload,
  ): Promise<FinancialRecurringEntity> {
    await this.assertReferences(user.sub, dto.walletId, dto.categoryId, dto);
    const saved = await this.recurringRepository.save(
      this.recurringRepository.create({
        ...this.normalize(dto),
        isActive: dto.isActive ?? true,
        isAutoCreate: dto.isAutoCreate ?? true,
        reminderOnly: dto.reminderOnly ?? false,
        account: { id: user.sub },
      }),
    );
    return this.findOwned(saved.id, user.sub);
  }

  async update(
    id: number,
    dto: FinancialRecurring_Update_Request,
    user: JwtPayload,
  ): Promise<FinancialRecurringEntity> {
    const rule = await this.findOwned(id, user.sub);
    const merged = {
      name: rule.name,
      recurringType: rule.recurringType,
      frequency: rule.frequency,
      transactionType: rule.transactionType,
      amount: Number(rule.amount),
      walletId: rule.walletId,
      categoryId: rule.categoryId ?? null,
      dayOfMonth: rule.dayOfMonth ?? null,
      intervalDays: rule.intervalDays ?? null,
      nextRunAt: new Date(rule.nextRunAt).toISOString(),
      description: rule.description ?? null,
      merchant: rule.merchant ?? null,
      tags: rule.tags ?? null,
      ...dto,
    };
    if (
      merged.frequency === FINANCIAL_RECURRING_FREQUENCY.MONTHLY &&
      !merged.dayOfMonth
    ) {
      throw new BadRequestException("dayOfMonth is required for monthly rules");
    }
    if (
      merged.frequency === FINANCIAL_RECURRING_FREQUENCY.EVERY_N_DAYS &&
      !merged.intervalDays
    ) {
      throw new BadRequestException(
        "intervalDays is required for every_n_days rules",
      );
    }
    await this.assertReferences(
      user.sub,
      merged.walletId,
      merged.categoryId,
      merged,
    );

    const normalized = this.normalize(merged);
    await this.recurringRepository.update(
      { id: rule.id },
      {
        ...normalized,
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.isAutoCreate !== undefined
          ? { isAutoCreate: dto.isAutoCreate }
          : {}),
        ...(dto.reminderOnly !== undefined
          ? { reminderOnly: dto.reminderOnly }
          : {}),
      },
    );
    return this.findOwned(rule.id, user.sub);
  }

  async remove(id: number, user: JwtPayload): Promise<boolean> {
    const result = await this.recurringRepository.softDelete({
      id,
      account: { id: user.sub },
    });
    if (!result.affected) {
      throw new NotFoundException("Recurring rule not found");
    }
    return true;
  }

  async removeMany(
    ids: number[],
    user: JwtPayload,
  ): Promise<{ deleted: number }> {
    const result = await this.recurringRepository.softDelete({
      id: In([...new Set(ids)]),
      account: { id: user.sub },
    });
    return { deleted: result.affected ?? 0 };
  }

  private async findOwned(
    id: number,
    accountId: number,
  ): Promise<FinancialRecurringEntity> {
    const rule = await this.recurringRepository.findOne({
      where: { id, account: { id: accountId } },
      relations: { wallet: true, category: true },
    });
    if (!rule) throw new NotFoundException("Recurring rule not found");
    return rule;
  }

  /** Ví (và danh mục nếu có) phải thuộc tài khoản; danh mục đúng loại thu/chi. */
  private async assertReferences(
    accountId: number,
    walletId: number,
    categoryId: number | null | undefined,
    rule: { transactionType: "income" | "expense" },
  ) {
    const wallet = await this.walletRepository.exists({
      where: { id: walletId, account: { id: accountId } },
    });
    if (!wallet) throw new BadRequestException("Wallet not found");

    if (categoryId == null) return;
    const category = await this.categoryRepository.findOne({
      where: { id: categoryId, account: { id: accountId } },
    });
    if (!category) throw new BadRequestException("Category not found");
    const expected =
      rule.transactionType === "income"
        ? FINANCIAL_CATEGORY_TYPE.INCOME
        : FINANCIAL_CATEGORY_TYPE.EXPENSE;
    if (category.type && category.type !== expected) {
      throw new BadRequestException(
        `Category must be of type ${expected} for a ${rule.transactionType} rule`,
      );
    }
  }

  /** Chỉ giữ trường hợp lệ với tần suất; chuỗi rỗng → null. */
  private normalize(dto: FinancialRecurring_Create_Request) {
    const monthly = dto.frequency === FINANCIAL_RECURRING_FREQUENCY.MONTHLY;
    const everyN = dto.frequency === FINANCIAL_RECURRING_FREQUENCY.EVERY_N_DAYS;
    const text = (value?: string | null) => value?.trim() || null;
    return {
      name: dto.name.trim(),
      ...(dto.recurringType ? { recurringType: dto.recurringType } : {}),
      frequency: dto.frequency,
      transactionType: dto.transactionType,
      amount: Number(dto.amount),
      walletId: dto.walletId,
      categoryId: dto.categoryId ?? null,
      dayOfMonth: monthly ? Number(dto.dayOfMonth) : null,
      intervalDays: everyN ? Number(dto.intervalDays) : null,
      nextRunAt: new Date(dto.nextRunAt),
      description: text(dto.description),
      merchant: text(dto.merchant),
      tags: dto.tags?.length ? dto.tags.map((tag) => tag.trim()) : null,
    };
  }

  // -------------------------------------------------------------- run due

  async runDueForAccount(
    user: JwtPayload,
  ): Promise<FinancialRecurring_RunDue_Response> {
    return this.processDue({ accountId: user.sub });
  }

  async runDueForAllAccounts(): Promise<FinancialRecurring_RunDue_Response> {
    return this.processDue({});
  }

  private async processDue({
    accountId,
  }: {
    accountId?: number;
  }): Promise<FinancialRecurring_RunDue_Response> {
    const now = new Date();

    const dueRules = await this.recurringRepository.find({
      where: {
        isActive: true,
        nextRunAt: LessThanOrEqual(now),
        ...(accountId
          ? {
              account: {
                id: accountId,
              },
            }
          : {}),
      },
      relations: {
        account: true,
      },
      order: {
        nextRunAt: "ASC",
      },
    });

    let createdTransactions = 0;
    let reminderRules = 0;
    let failedRules = 0;

    for (const rule of dueRules) {
      try {
        if (rule.reminderOnly || !rule.isAutoCreate) {
          // Chỉ nhắc / tạo thủ công: không tạo giao dịch, chỉ dời sang lần sau
          // (thông báo recurring_due đã nhắc trước đó)
          reminderRules += 1;
        } else {
          const transactionType =
            rule.transactionType === "income"
              ? FINANCIAL_TRANSACTION_TYPE.INCOME
              : FINANCIAL_TRANSACTION_TYPE.EXPENSE;

          await this.transactionService.createAutomatedTransaction({
            accountId: rule.account.id,
            walletId: rule.walletId,
            amount: Number(rule.amount),
            categoryId: rule.categoryId ?? undefined,
            description: rule.description ?? rule.name,
            merchant: rule.merchant ?? undefined,
            location: rule.location ?? undefined,
            tags: rule.tags ?? undefined,
            type: transactionType,
            date: rule.nextRunAt ? new Date(rule.nextRunAt) : now,
          });

          createdTransactions += 1;
        }

        // Cập nhật trạng thái
        rule.lastRunAt = now;

        // Tính thời điểm tiếp theo từ nextRunAt cũ để chống trôi lịch
        const nextDate = this.computeNextRunAt(
          rule,
          rule.nextRunAt ? new Date(rule.nextRunAt) : now,
        );

        rule.nextRunAt = nextDate;

        await this.recurringRepository.save(rule);
      } catch {
        failedRules += 1;
      }
    }

    return {
      totalDueRules: dueRules.length,
      createdTransactions,
      reminderRules,
      failedRules,
    };
  }

  private computeNextRunAt(
    rule: FinancialRecurringEntity,
    baseDate: Date,
  ): Date {
    let next = dayjs(baseDate);

    if (rule.frequency === FINANCIAL_RECURRING_FREQUENCY.WEEKLY) {
      return next.add(1, "week").toDate();
    }

    if (rule.frequency === FINANCIAL_RECURRING_FREQUENCY.EVERY_N_DAYS) {
      const days = Math.max(1, Number(rule.intervalDays ?? 1));
      return next.add(days, "day").toDate();
    }

    if (rule.frequency === FINANCIAL_RECURRING_FREQUENCY.MONTHLY) {
      const targetDay = Math.max(
        1,
        Math.min(31, Number(rule.dayOfMonth ?? next.date())),
      );

      next = next.add(1, "month");

      const daysInMonth = next.daysInMonth();
      const finalDay = Math.min(targetDay, daysInMonth);

      return next.date(finalDay).toDate();
    }

    return next.add(1, "month").toDate();
  }
}
