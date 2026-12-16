export enum FINANCIAL_NOTIFICATION_TYPE {
  BUDGET_ALERT = "budget_alert",
  CREDIT_CARD_DUE = "credit_card_due",
  BALANCE_MISMATCH = "balance_mismatch",
  /** Giao dịch chờ xác nhận quá lâu */
  PENDING_TRANSACTION = "pending_transaction",
  /** Khoản chi đã xác nhận nhưng chưa gắn danh mục */
  UNCATEGORIZED_TRANSACTION = "uncategorized_transaction",
  /** Mục tiêu sắp tới hạn / quá hạn / đã đạt */
  GOAL = "goal",
  /** Khoản nợ (phải trả hoặc phải thu) sắp tới hạn / quá hạn */
  DEBT_DUE = "debt_due",
  /** Giao dịch định kỳ sắp tới */
  RECURRING_DUE = "recurring_due",
  /** Có vẻ lương đã về: gợi ý ngày bắt đầu kỳ */
  CYCLE_SUGGESTION = "cycle_suggestion",
  /** Tổng kết kỳ vừa kết thúc */
  CYCLE_SUMMARY = "cycle_summary",
  SYSTEM = "system",
}

export enum FINANCIAL_NOTIFICATION_LEVEL {
  INFO = "info",
  WARNING = "warning",
  CRITICAL = "critical",
}
