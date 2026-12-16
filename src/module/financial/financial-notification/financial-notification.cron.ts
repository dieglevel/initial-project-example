import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { FinancialSmartAlertsService } from "./financial-smart-alerts.service";

@Injectable()
export class FinancialNotificationCron {
  private readonly logger = new Logger(FinancialNotificationCron.name);

  constructor(
    private readonly smartAlertsService: FinancialSmartAlertsService,
  ) {}

  /**
   * Mỗi giờ từ 07:00 tới 22:00 (giờ VN) — vượt ngân sách được báo trong ngày
   * thay vì đợi sáng hôm sau. dedupeKey đảm bảo mỗi cảnh báo chỉ tạo một lần.
   */
  @Cron("0 7-22 * * *", { timeZone: "Asia/Ho_Chi_Minh" })
  async runSmartAlerts() {
    const result = await this.smartAlertsService.runForAllAccounts();
    const created = Object.entries(result.created)
      .filter(([, n]) => n > 0)
      .map(([kind, n]) => `${kind} +${n}`)
      .join(", ");
    this.logger.log(
      `Smart alerts: ${created || "nothing new"}, failed ${result.failed}`,
    );
  }
}
