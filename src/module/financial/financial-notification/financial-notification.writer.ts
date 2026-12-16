import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { FinancialNotificationEntity } from "./_entities/financial-notification.entity";
import type { NewNotification } from "./notification.util";

/** Nơi duy nhất tạo thông báo: chống trùng theo `dedupeKey`. */
@Injectable()
export class FinancialNotificationWriter {
  constructor(
    @InjectRepository(FinancialNotificationEntity)
    private readonly notificationRepository: Repository<FinancialNotificationEntity>,
  ) {}

  /**
   * Tạo nếu `dedupeKey` chưa từng có (kể cả thông báo đã xóa mềm, để xóa rồi
   * không bị tạo lại). Trả về true nếu vừa tạo.
   */
  async createIfAbsent(input: NewNotification): Promise<boolean> {
    const exists = await this.notificationRepository.exists({
      where: { dedupeKey: input.dedupeKey, account: { id: input.accountId } },
      withDeleted: true,
    });
    if (exists) return false;

    await this.notificationRepository.save(
      this.notificationRepository.create({
        title: input.title,
        message: input.message,
        type: input.type,
        level: input.level,
        dedupeKey: input.dedupeKey,
        metadata: input.metadata,
        isRead: false,
        account: { id: input.accountId },
      }),
    );
    return true;
  }
}
