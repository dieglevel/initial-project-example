import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsBoolean, IsInt, IsOptional, Max, Min } from "class-validator";
import { FinancialNotificationEntity } from "../_entities/financial-notification.entity";

export class FinancialNotification_List_Request {
  @ApiPropertyOptional({ default: 20, maximum: 50 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    description: "Lấy các thông báo có id nhỏ hơn (trang sau)",
  })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  beforeId?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  unreadOnly?: boolean;
}

export class FinancialNotification_List_Response {
  @ApiProperty({ type: [FinancialNotificationEntity] })
  items: FinancialNotificationEntity[];

  @ApiProperty()
  hasMore: boolean;

  @ApiProperty()
  unreadCount: number;
}

export class FinancialNotification_UnreadCount_Response {
  @ApiProperty()
  count: number;
}

export class FinancialNotification_MarkAllRead_Response {
  @ApiProperty()
  updated: number;
}
