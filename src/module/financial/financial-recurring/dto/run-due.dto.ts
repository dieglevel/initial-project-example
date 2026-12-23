export class FinancialRecurring_RunDue_Response {
  totalDueRules: number;
  createdTransactions: number;
  reminderRules: number;
  /** Đã được lượt chạy khác (cron / người dùng bấm) xử lý trước: bỏ qua. */
  skippedRules: number;
  failedRules: number;
}
