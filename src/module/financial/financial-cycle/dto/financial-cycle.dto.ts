import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsDateString, IsOptional, Matches } from "class-validator";
import { FINANCIAL_CYCLE_SOURCE } from "../financial-cycle.enum";

export const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export class FinancialCycle_Range_Response {
  @ApiProperty({ example: "2026-12" })
  month: string;

  @ApiProperty({ example: "2026-11-27" })
  startDate: string;

  @ApiProperty({ example: "2026-12-26" })
  endDate: string;

  @ApiProperty({ enum: FINANCIAL_CYCLE_SOURCE })
  source: FINANCIAL_CYCLE_SOURCE;
}

export class FinancialCycle_Current_Request {
  @ApiPropertyOptional({ description: "YYYY-MM-DD, mặc định hôm nay (giờ VN)" })
  @IsOptional()
  @IsDateString()
  date?: string;
}

export class FinancialCycle_List_Request {
  @ApiPropertyOptional({ example: "2026-01" })
  @IsOptional()
  @Matches(MONTH_REGEX)
  fromMonth?: string;

  @ApiPropertyOptional({ example: "2026-12" })
  @IsOptional()
  @Matches(MONTH_REGEX)
  toMonth?: string;
}

export class FinancialCycle_Upsert_Request {
  @ApiProperty({ example: "2026-11-27" })
  @IsDateString()
  startDate: string;
}
