import { BadRequestException, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import dayjs from "dayjs";
import { Repository } from "typeorm";
import type { JwtPayload } from "@/module/auth/payload.type";
import {
  addMonths,
  findCycleMonth,
  findNonIncreasingCycle,
  resolveCycleRange,
  type CycleStarts,
} from "../financial-setting/cycle.helper";
import { FinancialCycleEntity } from "./_entities/financial-cycle.entity";
import { FINANCIAL_CYCLE_SOURCE } from "./financial-cycle.enum";
import {
  MONTH_REGEX,
  type FinancialCycle_List_Request,
  type FinancialCycle_Range_Response,
} from "./dto/financial-cycle.dto";

/** "YYYY-MM-DD" theo giờ Việt Nam (không phụ thuộc múi giờ server) */
const todayVN = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
    new Date(),
  );

const MAX_LIST_MONTHS = 36;

interface CycleContext {
  starts: CycleStarts;
  sources: ReadonlyMap<string, FINANCIAL_CYCLE_SOURCE>;
}

/**
 * Nguồn duy nhất để biết một kỳ chi tiêu bắt đầu / kết thúc ngày nào.
 * Dashboard, budget danh mục và FE đều đi qua đây.
 *
 * Tháng chưa có bản ghi được suy ra từ kỳ đã lưu gần nhất (giữ ngày trong
 * tháng); chưa có kỳ nào thì bắt đầu ngày 1. Xem cycle.helper.ts.
 */
@Injectable()
export class FinancialCycleService {
  constructor(
    @InjectRepository(FinancialCycleEntity)
    private readonly cycleRepository: Repository<FinancialCycleEntity>,
  ) {}

  // ---------------------------------------------------------------- reads

  /** Khoảng ngày của kỳ tháng `month` (YYYY-MM). */
  async getRange(
    accountId: number,
    month: string,
  ): Promise<FinancialCycle_Range_Response> {
    this.assertMonth(month);
    return this.toRange(month, await this.loadContext(accountId));
  }

  /** Kỳ chứa ngày `date` (mặc định hôm nay theo giờ VN). */
  async getCurrent(
    accountId: number,
    date: string = todayVN(),
  ): Promise<FinancialCycle_Range_Response> {
    const ctx = await this.loadContext(accountId);
    const day = dayjs(date).format("YYYY-MM-DD");
    return this.toRange(findCycleMonth(day, ctx.starts), ctx);
  }

  /** Danh sách kỳ (mới nhất trước) để hiển thị / chỉnh sửa. */
  async list(
    accountId: number,
    query: FinancialCycle_List_Request,
  ): Promise<FinancialCycle_Range_Response[]> {
    const ctx = await this.loadContext(accountId);
    const current = findCycleMonth(todayVN(), ctx.starts);
    const toMonth = query.toMonth ?? addMonths(current, 1);
    const fromMonth = query.fromMonth ?? addMonths(toMonth, -12);
    if (fromMonth > toMonth) {
      throw new BadRequestException("fromMonth must be <= toMonth");
    }

    const months: string[] = [];
    for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) {
      months.push(m);
      if (months.length > MAX_LIST_MONTHS) {
        throw new BadRequestException(
          `At most ${MAX_LIST_MONTHS} months can be listed`,
        );
      }
    }
    return months.reverse().map((month) => this.toRange(month, ctx));
  }

  // --------------------------------------------------------------- writes

  /** Đặt ngày bắt đầu cho kỳ tháng `month`. */
  async upsert(
    month: string,
    startDate: string,
    user: JwtPayload,
  ): Promise<FinancialCycle_Range_Response> {
    this.assertMonth(month);
    const accountId = user.sub;
    const start = dayjs(startDate).format("YYYY-MM-DD");

    // Kỳ tháng M chỉ được bắt đầu trong khoảng tháng M-1 .. M+1
    const minStart = `${addMonths(month, -1)}-01`;
    const maxStart = dayjs(`${addMonths(month, 1)}-01`)
      .endOf("month")
      .format("YYYY-MM-DD");
    if (start < minStart || start > maxStart) {
      throw new BadRequestException(
        `Start date of cycle ${month} must be between ${minStart} and ${maxStart}`,
      );
    }

    const ctx = await this.loadContext(accountId);
    const next = new Map(ctx.starts).set(month, start);
    this.assertIncreasing(next, month);

    await this.cycleRepository.upsert(
      {
        accountId,
        month,
        startDate: start,
        source: FINANCIAL_CYCLE_SOURCE.MANUAL,
      },
      { conflictPaths: ["accountId", "month"] },
    );
    return this.getRange(accountId, month);
  }

  /**
   * "Bắt đầu kỳ mới hôm nay": kỳ tháng kế tiếp bắt đầu từ hôm nay,
   * kỳ hiện tại tự kết thúc vào hôm qua.
   */
  async startToday(user: JwtPayload): Promise<FinancialCycle_Range_Response> {
    const today = todayVN();
    const current = await this.getCurrent(user.sub, today);
    if (current.startDate === today) return current;
    return this.upsert(addMonths(current.month, 1), today, user);
  }

  /** Bỏ ngày đã lưu → kỳ được suy ra từ kỳ đã lưu gần nhất. */
  async reset(
    month: string,
    user: JwtPayload,
  ): Promise<FinancialCycle_Range_Response> {
    this.assertMonth(month);
    const ctx = await this.loadContext(user.sub);
    if (ctx.starts.has(month)) {
      const next = new Map(ctx.starts);
      next.delete(month);
      this.assertIncreasing(next, month);
    }
    // Hard delete: soft-deleted rows would still hold the unique (accountId, month)
    await this.cycleRepository.delete({ accountId: user.sub, month });
    return this.getRange(user.sub, month);
  }

  // -------------------------------------------------------------- helpers

  private assertMonth(month: string) {
    if (!MONTH_REGEX.test(month)) {
      throw new BadRequestException("month must be YYYY-MM");
    }
  }

  /**
   * Changing month M changes inferred starts up to the nearest stored
   * cycles on both sides, so check that whole span is still increasing.
   */
  private assertIncreasing(starts: CycleStarts, month: string) {
    const stored = [...starts.keys()];
    const before = stored.filter((m) => m < month).sort();
    const after = stored.filter((m) => m > month).sort();
    const from = before.at(-1) ?? addMonths(month, -1);
    const to = after[0] ?? addMonths(month, 1);
    const bad = findNonIncreasingCycle(starts, from, to);
    if (bad) {
      throw new BadRequestException(
        `Cycle ${bad} would not start after the previous cycle`,
      );
    }
  }

  /** All stored cycles of the account (a few rows per year). */
  private async loadContext(accountId: number): Promise<CycleContext> {
    const rows = await this.cycleRepository.find({ where: { accountId } });
    return {
      starts: new Map(rows.map((row) => [row.month, row.startDate])),
      sources: new Map(rows.map((row) => [row.month, row.source])),
    };
  }

  private toRange(
    month: string,
    ctx: CycleContext,
  ): FinancialCycle_Range_Response {
    const { start, end } = resolveCycleRange(month, ctx.starts);
    return {
      month,
      startDate: start,
      endDate: end,
      source: ctx.sources.get(month) ?? FINANCIAL_CYCLE_SOURCE.DEFAULT,
    };
  }
}
