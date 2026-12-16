import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import {
  FINANCIAL_RECURRING_FREQUENCY,
  FINANCIAL_RECURRING_TYPE,
} from "../financial-recurring.enum";

export class FinancialRecurring_Create_Request {
  @ApiProperty()
  @IsString()
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({
    enum: FINANCIAL_RECURRING_TYPE,
    default: FINANCIAL_RECURRING_TYPE.OTHER,
  })
  @IsOptional()
  @IsEnum(FINANCIAL_RECURRING_TYPE)
  recurringType?: FINANCIAL_RECURRING_TYPE;

  @ApiProperty({ enum: FINANCIAL_RECURRING_FREQUENCY })
  @IsEnum(FINANCIAL_RECURRING_FREQUENCY)
  frequency: FINANCIAL_RECURRING_FREQUENCY;

  @ApiProperty({ enum: ["income", "expense"] })
  @IsIn(["income", "expense"])
  transactionType: "income" | "expense";

  @ApiProperty({ description: "Số tiền mỗi lần (> 0)" })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  walletId: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  categoryId?: number | null;

  /** Bắt buộc khi frequency = monthly */
  @ApiPropertyOptional({ minimum: 1, maximum: 31 })
  @ValidateIf(
    (o: FinancialRecurring_Create_Request) =>
      o.frequency === FINANCIAL_RECURRING_FREQUENCY.MONTHLY,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(31)
  dayOfMonth?: number | null;

  /** Bắt buộc khi frequency = every_n_days */
  @ApiPropertyOptional({ minimum: 1 })
  @ValidateIf(
    (o: FinancialRecurring_Create_Request) =>
      o.frequency === FINANCIAL_RECURRING_FREQUENCY.EVERY_N_DAYS,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  intervalDays?: number | null;

  @ApiProperty({ description: "Lần chạy tiếp theo (ISO 8601)" })
  @IsDateString()
  nextRunAt: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isAutoCreate?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  reminderOnly?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  merchant?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  @ArrayMaxSize(20)
  tags?: string[] | null;
}

export class FinancialRecurring_Update_Request extends PartialType(
  FinancialRecurring_Create_Request,
) {}

export class FinancialRecurring_DeleteMany_Request {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @Type(() => Number)
  @IsInt({ each: true })
  ids: number[];
}

export class FinancialRecurring_DeleteMany_Response {
  deleted: number;
}
