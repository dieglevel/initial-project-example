export enum FINANCIAL_CYCLE_SOURCE {
  /** Người dùng tự nhập ngày bắt đầu kỳ */
  MANUAL = "MANUAL",
  /** Tự dò từ giao dịch lương (thu nhập lớn nhất) khi migrate dữ liệu cũ */
  DETECTED = "DETECTED",
  /** Không có bản ghi: suy ra từ kỳ đã lưu gần nhất (hoặc ngày 1) */
  DEFAULT = "DEFAULT",
}
