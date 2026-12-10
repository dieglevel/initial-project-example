import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth } from "@nestjs/swagger";
import { ApiBaseResponse } from "@/common/decorator/api-swagger/api-base-response.decorator";
import { CurrentUser } from "@/module/auth/decorator/current-user.decorator";
import type { JwtPayload } from "@/module/auth/payload.type";
import { FinancialCycleService } from "./financial-cycle.service";
import {
  FinancialCycle_Current_Request,
  FinancialCycle_List_Request,
  FinancialCycle_Range_Response,
  FinancialCycle_Upsert_Request,
} from "./dto/financial-cycle.dto";

@Controller("financial-cycle")
@ApiBearerAuth("access-token")
export class FinancialCycleController {
  constructor(private readonly service: FinancialCycleService) {}

  /** Kỳ chứa ngày `date` (mặc định hôm nay). */
  @Get("current")
  @HttpCode(200)
  @ApiBaseResponse(FinancialCycle_Range_Response)
  current(
    @Query() query: FinancialCycle_Current_Request,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.getCurrent(user.sub, query.date);
  }

  /** Danh sách kỳ, mới nhất trước. */
  @Get("list")
  @HttpCode(200)
  @ApiBaseResponse(FinancialCycle_Range_Response, { isArray: true })
  list(
    @Query() query: FinancialCycle_List_Request,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.list(user.sub, query);
  }

  /** Khoảng ngày của kỳ tháng `month` (YYYY-MM). */
  @Get("range/:month")
  @HttpCode(200)
  @ApiBaseResponse(FinancialCycle_Range_Response)
  range(@Param("month") month: string, @CurrentUser() user: JwtPayload) {
    return this.service.getRange(user.sub, month);
  }

  /** Bắt đầu kỳ mới từ hôm nay. */
  @Post("start-today")
  @HttpCode(200)
  @ApiBaseResponse(FinancialCycle_Range_Response)
  startToday(@CurrentUser() user: JwtPayload) {
    return this.service.startToday(user);
  }

  /** Nhập tay ngày bắt đầu của kỳ tháng `month`. */
  @Put(":month")
  @HttpCode(200)
  @ApiBaseResponse(FinancialCycle_Range_Response)
  upsert(
    @Param("month") month: string,
    @Body() body: FinancialCycle_Upsert_Request,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.upsert(month, body.startDate, user);
  }

  /** Xóa ngày đã nhập → kỳ được suy ra từ kỳ đã lưu gần nhất. */
  @Delete(":month")
  @HttpCode(200)
  @ApiBaseResponse(FinancialCycle_Range_Response)
  reset(@Param("month") month: string, @CurrentUser() user: JwtPayload) {
    return this.service.reset(month, user);
  }
}
