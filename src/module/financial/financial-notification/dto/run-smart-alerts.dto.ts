import { ApiProperty } from "@nestjs/swagger";

export class FinancialNotification_RunSmartAlerts_Response {
  /** Số thông báo vừa tạo theo loại cảnh báo (budget, creditCard, goal, ...) */
  @ApiProperty({ type: "object", additionalProperties: { type: "number" } })
  created: Record<string, number>;
  /** Tổng số thông báo vừa tạo */
  total: number;
  /** Số lần một loại cảnh báo bị lỗi (đã ghi log, không chặn loại khác) */
  failed: number;
}
