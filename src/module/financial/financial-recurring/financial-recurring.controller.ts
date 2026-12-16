import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ApiBaseResponse } from "@/common/decorator/api-swagger/api-base-response.decorator";
import { CurrentUser } from "@/module/auth/decorator/current-user.decorator";
import type { JwtPayload } from "@/module/auth/payload.type";
import { FinancialRecurringEntity } from "./_entities/financial-recurring.entity";
import { FinancialRecurringService } from "./financial-recurring.service";
import { FinancialRecurring_RunDue_Response } from "./dto/run-due.dto";
import {
  FinancialRecurring_Create_Request,
  FinancialRecurring_DeleteMany_Request,
  FinancialRecurring_DeleteMany_Response,
  FinancialRecurring_Update_Request,
} from "./dto/upsert.dto";

/**
 * Không dùng CreateGenericController: `/paging`, `/update/:id`, `/delete/:id`
 * của nó không giới hạn theo tài khoản. Mọi route ở đây chỉ chạm quy tắc của
 * người đang đăng nhập.
 */
@ApiTags("Financial Recurring")
@ApiBearerAuth("access-token")
@Controller("financial-recurring")
export class FinancialRecurringController {
  constructor(private readonly recurringService: FinancialRecurringService) {}

  @Get("/all")
  @ApiBaseResponse(FinancialRecurringEntity, { isArray: true })
  list(@CurrentUser() user: JwtPayload) {
    return this.recurringService.list(user);
  }

  @Post("/create")
  @ApiBaseResponse(FinancialRecurringEntity)
  create(
    @Body() body: FinancialRecurring_Create_Request,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.recurringService.create(body, user);
  }

  @Post("/update/:id")
  @HttpCode(200)
  @ApiBaseResponse(FinancialRecurringEntity)
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: FinancialRecurring_Update_Request,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.recurringService.update(id, body, user);
  }

  @Delete("/delete/:id")
  delete(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.recurringService.remove(id, user);
  }

  @Post("/delete-many")
  @HttpCode(200)
  @ApiBaseResponse(FinancialRecurring_DeleteMany_Response)
  deleteMany(
    @Body() body: FinancialRecurring_DeleteMany_Request,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.recurringService.removeMany(body.ids, user);
  }

  @Post("/run-due")
  @HttpCode(200)
  @ApiBaseResponse(FinancialRecurring_RunDue_Response)
  runDue(@CurrentUser() user: JwtPayload) {
    return this.recurringService.runDueForAccount(user);
  }
}
