import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { FinancialGoalEntity } from "../../financial-goal/_entities/financial-goal.entity";
import { FINANCIAL_GOAL_STATUS } from "../../financial-goal/financial-goal.enum";
import {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "../financial-notification.enum";
import { FinancialNotificationWriter } from "../financial-notification.writer";
import type { NewNotification } from "../notification.util";
import { dateVN, daysFromToday, ddmmyyyy, money } from "../notification.util";
import type { SmartAlert } from "./smart-alert.interface";

const DEADLINE_REMIND_DAYS = 7;

/**
 * Mục tiêu đang hoạt động:
 * - đã đủ tiền → nhắc đánh dấu hoàn thành;
 * - chưa đủ và còn ≤ 7 ngày tới hạn → nhắc;
 * - chưa đủ và đã quá hạn → báo một lần.
 */
@Injectable()
export class GoalAlert implements SmartAlert {
  readonly kind = "goal";

  constructor(
    @InjectRepository(FinancialGoalEntity)
    private readonly goalRepository: Repository<FinancialGoalEntity>,
    private readonly writer: FinancialNotificationWriter,
  ) {}

  async run(accountId: number): Promise<number> {
    const goals = await this.goalRepository.find({
      where: { accountId, status: FINANCIAL_GOAL_STATUS.ACTIVE },
    });

    let created = 0;
    for (const goal of goals) {
      const notification = this.build(accountId, goal);
      if (notification && (await this.writer.createIfAbsent(notification))) {
        created++;
      }
    }
    return created;
  }

  private build(
    accountId: number,
    goal: FinancialGoalEntity,
  ): NewNotification | null {
    const target = Number(goal.targetAmount);
    const current = Number(goal.currentAmount);
    if (!(target > 0)) return null;

    const deadline = goal.deadline ? dateVN(goal.deadline) : null;
    const daysLeft = deadline ? daysFromToday(deadline) : null;
    const percent = Math.floor((current / target) * 100);
    const base = {
      accountId,
      type: FINANCIAL_NOTIFICATION_TYPE.GOAL,
      metadata: {
        link: "/financial/goal",
        goalId: goal.id,
        currentAmount: current,
        targetAmount: target,
        deadline,
        daysLeft,
      },
    };

    if (current >= target) {
      return {
        ...base,
        dedupeKey: `GOAL_REACHED:${goal.id}:${target}`,
        level: FINANCIAL_NOTIFICATION_LEVEL.INFO,
        title: `Đã đạt mục tiêu ${goal.name}`,
        message: `Đã tích lũy ${money(current)} / ${money(target)}. Bạn có thể đánh dấu hoàn thành.`,
        metadata: { ...base.metadata, kind: "reached" },
      };
    }
    if (deadline === null || daysLeft === null) return null;

    const missing = `Mới đạt ${money(current)} / ${money(target)} (${percent}%), còn thiếu ${money(target - current)}.`;
    if (daysLeft < 0) {
      return {
        ...base,
        dedupeKey: `GOAL_OVERDUE:${goal.id}:${deadline}`,
        level: FINANCIAL_NOTIFICATION_LEVEL.CRITICAL,
        title: `Mục tiêu ${goal.name} đã quá hạn ${ddmmyyyy(deadline)}`,
        message: missing,
        metadata: { ...base.metadata, kind: "overdue" },
      };
    }
    if (daysLeft <= DEADLINE_REMIND_DAYS) {
      return {
        ...base,
        dedupeKey: `GOAL_DEADLINE:${goal.id}:${deadline}`,
        level: FINANCIAL_NOTIFICATION_LEVEL.WARNING,
        title:
          daysLeft === 0
            ? `Hôm nay là hạn mục tiêu ${goal.name}`
            : `Còn ${daysLeft} ngày tới hạn mục tiêu ${goal.name}`,
        message: missing,
        metadata: { ...base.metadata, kind: "deadline" },
      };
    }
    return null;
  }
}
