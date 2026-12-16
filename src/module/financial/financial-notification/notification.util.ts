import dayjs from "dayjs";
import type {
  FINANCIAL_NOTIFICATION_LEVEL,
  FINANCIAL_NOTIFICATION_TYPE,
} from "./financial-notification.enum";

const VN_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
});

/** "YYYY-MM-DD" theo giờ Việt Nam (không phụ thuộc múi giờ server) */
export const dateVN = (value: Date | string = new Date()) =>
  VN_DATE.format(new Date(value));

export const todayVN = () => dateVN();

/** Số ngày từ hôm nay (giờ VN) tới ngày `date` (YYYY-MM-DD); âm = đã qua */
export const daysFromToday = (date: string) =>
  dayjs(date).diff(dayjs(todayVN()), "day");

export const money = (value: number) =>
  `${Math.round(value).toLocaleString("vi-VN")} đ`;

export const ddmm = (date: string) => dayjs(date).format("DD/MM");

export const ddmmyyyy = (date: string) => dayjs(date).format("DD/MM/YYYY");

/** "28/11 – 27/12" */
export const period = (start: string, end: string) =>
  `${ddmm(start)} – ${ddmm(end)}`;

export interface NewNotification {
  accountId: number;
  type: FINANCIAL_NOTIFICATION_TYPE;
  level: FINANCIAL_NOTIFICATION_LEVEL;
  title: string;
  message: string;
  /** `link` = route FE; các trường còn lại để FE mở đúng chỗ */
  metadata?: Record<string, unknown>;
  /** Mỗi khoá chỉ tạo một lần, kể cả khi thông báo đã đọc hoặc đã xóa */
  dedupeKey: string;
}
