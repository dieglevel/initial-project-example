/** Một loại cảnh báo tự động: chạy cho một tài khoản, trả về số thông báo vừa tạo. */
export interface SmartAlert {
  /** Tên ngắn, dùng trong log và kết quả `run-smart-alerts` */
  readonly kind: string;
  run(accountId: number): Promise<number>;
}
