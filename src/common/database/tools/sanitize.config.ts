/**
 * Quy tắc làm sạch dữ liệu Production trước khi đưa vào Test.
 *
 * - `KEEP`: cột đã được xem xét và không chứa dữ liệu nhạy cảm.
 * - `rule(sql)`: thay giá trị bằng biểu thức SQL. NULL luôn được giữ là NULL.
 * - `EXCLUDE_DATA`: bảng chỉ lấy cấu trúc, dữ liệu không rời khỏi Production.
 *
 * Mọi cột chữ / JSON đều phải có mặt ở đây. Thêm cột mới mà quên khai báo thì
 * lệnh refresh dừng lại trước khi sao chép.
 */
export const KEEP = "keep";
export const EXCLUDE_DATA = "exclude-data";

export interface SanitizeRule {
  sql: string;
  /** Cột UNIQUE có giá trị đoán trước được: cập nhật hai lượt để không đụng giá trị cũ */
  unique?: boolean;
}
export type ColumnPolicy = typeof KEEP | SanitizeRule;
export type SanitizeConfig = Record<
  string,
  typeof EXCLUDE_DATA | Record<string, ColumnPolicy>
>;

const rule = (sql: string, options: { unique?: boolean } = {}) => ({
  sql,
  ...options,
});

/** Salt ngẫu nhiên mỗi lần chạy → không dò ngược được giá trị gốc từ hash. */
const SALT = "current_setting('sanitize.salt')";
const hash = (value: string) => `md5(${SALT} || ${value})`;
const redacted = rule("'[redacted]'");

export const SANITIZE_CONFIG = {
  auth_tokens: EXCLUDE_DATA,
  idempotency_record: EXCLUDE_DATA, // responseBody chứa nguyên phản hồi API
  migrations: { name: KEEP },

  account: {
    email: rule(`'user' || "id" || '@example.test'`, { unique: true }),
    username: rule(`'user' || "id"`, { unique: true }),
    password: rule("current_setting('sanitize.password_hash')"),
  },
  profile: {
    firstName: rule("'Test'"),
    lastName: rule(`'User ' || "id"`),
    dateOfBirth: rule("timestamp '1990-01-01'"),
  },
  feedback: {
    title: rule(`'Feedback ' || "id"`),
    content: redacted,
    contactEmail: rule(`'feedback' || "id" || '@example.test'`),
    contactName: rule(`'Contact ' || "id"`),
  },
  // Không giữ đường dẫn thật: Test dùng chung Cloudinary thì cron dọn file
  // có thể xóa ảnh của Production.
  files: {
    provider: rule(`'LocalDisk'::"files_provider_enum"`),
    storagePath: rule(`'sanitized/' || "id"`),
    fileKey: rule(`'sanitized-' || "id"`),
    originalName: rule(`'file-' || "id"`),
    metadata: redacted,
    mimeType: KEEP,
  },

  "financial-category": { name: KEEP, color: KEEP, icon: KEEP },
  "financial-category-budget": { month: KEEP },
  "financial-cycle": { month: KEEP, source: KEEP },
  income_plans: { month: KEEP },
  "financial-debt": {
    name: rule(`'Debt ' || "id"`),
    // Cùng một người → cùng tên giả, để vẫn thử được tính năng gộp nợ
    namePerson: rule(
      `'Person ' || left(${hash(`lower(btrim("namePerson"))`)}, 8)`,
    ),
    description: redacted,
  },
  "financial-debt-history": { note: redacted },
  "financial-goal": {
    name: rule(`'Goal ' || "id"`),
    description: redacted,
    imageUrl: rule("NULL"),
  },
  "financial-goal-history": { note: redacted, period: KEEP },
  "financial-notification": {
    title: rule(`'Notification ' || "id"`),
    message: redacted,
    dedupeKey: KEEP,
    // Chỉ giữ các khóa giao diện cần để điều hướng
    metadata: rule(
      `(SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        FROM jsonb_each(CASE WHEN jsonb_typeof("metadata") = 'object' THEN "metadata" ELSE '{}'::jsonb END) e
        WHERE e.key IN ('kind', 'month', 'suggestedStartDate', 'link'))`,
    ),
  },
  "financial-record": {
    apiKey: rule(hash(`"apiKey"`)),
    record: rule("'{}'::json"), // nguyên văn thông báo ngân hàng
    idNotification: rule(hash(`"idNotification"`)),
    appPackage: KEEP,
    status: KEEP,
  },
  "financial-recurring": {
    name: rule(`'Recurring ' || "id"`),
    description: redacted,
    merchant: redacted,
    location: redacted,
    tags: rule("NULL"),
  },
  "financial-transaction": {
    description: rule(`'Transaction ' || "id"`),
    merchant: rule(`'Merchant ' || left(${hash(`"merchant"`)}, 6)`),
    location: redacted,
    receiptImageUrl: rule("NULL"),
  },
  "financial-transaction-item": { description: rule(`'Item ' || "id"`) },
  "financial-wallet": {
    name: rule(`'Wallet ' || "id"`),
    institutionName: KEEP,
    accountNumberMasked: rule("'****0000'"),
    apiKey: rule(hash(`"apiKey"`)), // cùng công thức với financial-record.apiKey
    color: KEEP,
    icon: KEEP,
  },

  c4_player: {
    id: KEEP,
    name: rule(`'Player ' || left(${hash(`"id"`)}, 6)`),
    secretHash: rule(hash(`"secretHash"`)),
  },
  c4_room: { id: KEEP, createdBy: KEEP, name: rule("'Room'") },
  c4_chat_message: {
    roomId: KEEP,
    playerId: KEEP,
    playerName: rule(`'Player ' || left(${hash(`"playerId"`)}, 6)`),
    text: redacted,
  },
} satisfies SanitizeConfig;

/**
 * Chế độ dữ liệu thật (chỉ cho Test trên localhost): giữ nguyên mọi thứ, trừ
 * phiên đăng nhập và đường dẫn file (để Test không xóa được ảnh của Production).
 */
export const REAL_DATA_CONFIG: SanitizeConfig = Object.fromEntries(
  Object.entries<SanitizeConfig[string]>(SANITIZE_CONFIG).map(
    ([table, policy]) => [
      table,
      policy === EXCLUDE_DATA || table === "files"
        ? policy
        : Object.fromEntries(
            Object.keys(policy).map((column) => [column, KEEP]),
          ),
    ],
  ),
);
