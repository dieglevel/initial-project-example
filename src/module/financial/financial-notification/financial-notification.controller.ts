import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth } from "@nestjs/swagger";
import { ApiBaseResponse } from "@/common/decorator/api-swagger/api-base-response.decorator";
import { CurrentUser } from "@/module/auth/decorator/current-user.decorator";
import type { JwtPayload } from "@/module/auth/payload.type";
import { FinancialNotificationService } from "./financial-notification.service";
import { FinancialSmartAlertsService } from "./financial-smart-alerts.service";
import { FinancialNotification_GetAll_Response } from "./dto/get-all.dto";
import { FinancialNotification_MarkRead_Response } from "./dto/mark-read.dto";
import { FinancialNotification_RunSmartAlerts_Response } from "./dto/run-smart-alerts.dto";
import {
  FinancialNotification_List_Request,
  FinancialNotification_List_Response,
  FinancialNotification_MarkAllRead_Response,
  FinancialNotification_UnreadCount_Response,
} from "./dto/list.dto";

/**
 * Mọi endpoint đều chỉ đọc / sửa thông báo của chính người dùng.
 * (Trước đây kế thừa CreateGenericController: /paging, /update, /delete
 * không lọc theo tài khoản.)
 */
@Controller("financial-notification")
@ApiBearerAuth("access-token")
export class FinancialNotificationController {
  constructor(
    private readonly service: FinancialNotificationService,
    private readonly smartAlertsService: FinancialSmartAlertsService,
  ) {}

  @Get("/list")
  @HttpCode(200)
  @ApiBaseResponse(FinancialNotification_List_Response)
  list(
    @Query() query: FinancialNotification_List_Request,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.list(query, user);
  }

  @Get("/unread-count")
  @HttpCode(200)
  @ApiBaseResponse(FinancialNotification_UnreadCount_Response)
  async unreadCount(@CurrentUser() user: JwtPayload) {
    return { count: await this.service.countUnread(user) };
  }

  @Get("/unread")
  @HttpCode(200)
  @ApiBaseResponse(FinancialNotification_GetAll_Response, { isArray: true })
  getUnread(@CurrentUser() user: JwtPayload) {
    return this.service.getUnread(user);
  }

  @Post("/mark-read/:id")
  @HttpCode(200)
  @ApiBaseResponse(FinancialNotification_MarkRead_Response)
  markRead(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.markAsRead(id, user);
  }

  @Post("/mark-all-read")
  @HttpCode(200)
  @ApiBaseResponse(FinancialNotification_MarkAllRead_Response)
  markAllRead(@CurrentUser() user: JwtPayload) {
    return this.service.markAllAsRead(user);
  }

  @Delete("/delete/:id")
  @HttpCode(200)
  delete(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.remove(id, user);
  }

  /** Chạy kiểm tra cảnh báo ngay cho tài khoản hiện tại */
  @Post("/run-smart-alerts")
  @HttpCode(200)
  @ApiBaseResponse(FinancialNotification_RunSmartAlerts_Response)
  runSmartAlerts(@CurrentUser() user: JwtPayload) {
    return this.smartAlertsService.runForAccount(user);
  }
}
