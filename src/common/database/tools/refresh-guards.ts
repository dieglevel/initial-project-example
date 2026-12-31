import {
  type DatabaseConnection,
  isLocalConnection,
  isProductionName,
  isSameDatabase,
  isTestName,
} from "../database-target";

/** Ghi vào COMMENT của DB do lệnh refresh tạo. Chỉ DB có dấu này mới được xóa. */
export const MANAGED_MARKER = "managed-by:db-refresh role:test";
const STAGING_SUFFIX = "_refreshing";
const MAX_IDENTIFIER_LENGTH = 63;
const SYSTEM_DATABASES = [
  "postgres",
  "template0",
  "template1",
  "defaultdb",
  "_aiven",
];

export interface ServerIdentity {
  /** Thời điểm server khởi động, tính tới micro giây: nhận ra cùng một server dù khác hostname */
  startedAt: string;
  database: string;
  majorVersion: number;
}

export interface SourceAccess {
  isSuperuser: boolean;
  canWrite: boolean;
  /** Tài khoản Test có CONNECT được vào Production không (null: role không tồn tại ở đó) */
  testUserCanConnect: boolean | null;
}

export const getStagingName = (testDatabase: string) =>
  `${testDatabase}${STAGING_SUFFIX}`;

export function assertDisposableName(
  database: string,
  productionDatabase: string,
) {
  if (
    !isTestName(database) ||
    isProductionName(database) ||
    SYSTEM_DATABASES.includes(database.toLowerCase()) ||
    database.toLowerCase() === productionDatabase.toLowerCase()
  ) {
    throw new Error(
      `Refusing to touch database "${database}": the name must contain "test" and must not look like production`,
    );
  }
}

/** Kiểm tra cấu hình, trước khi mở bất kỳ kết nối nào. */
export function assertRefreshConfig(
  source: DatabaseConnection,
  target: DatabaseConnection,
) {
  if (isSameDatabase(source, target)) {
    throw new Error("Source and target are the same database");
  }
  assertDisposableName(target.database, source.database);
  if (
    Buffer.byteLength(getStagingName(target.database)) > MAX_IDENTIFIER_LENGTH
  ) {
    throw new Error("The Test database name is too long");
  }
  if (source.user === target.user || source.password === target.password) {
    throw new Error("Production and Test must not share credentials");
  }
}

export type RefreshData = "sanitized" | "real";

/** Dữ liệu thật chỉ được chép vào Postgres trên chính máy đang chạy lệnh. */
export function parseRefreshData(
  value: string | undefined,
  target: DatabaseConnection,
): RefreshData {
  const data = value || "sanitized";
  if (data !== "sanitized" && data !== "real") {
    throw new Error("DATABASE_REFRESH_DATA must be sanitized or real");
  }
  if (data === "real" && !isLocalConnection(target)) {
    throw new Error(
      "DATABASE_REFRESH_DATA=real is only allowed when Test runs on localhost",
    );
  }
  return data;
}

/** Kiểm tra trên server thật: bắt được cả trường hợp hai hostname trỏ cùng một DB. */
export function assertServers(source: ServerIdentity, target: ServerIdentity) {
  if (
    source.startedAt === target.startedAt &&
    source.database === target.database
  ) {
    throw new Error("Source and target resolve to the same live database");
  }
  if (source.majorVersion !== target.majorVersion) {
    throw new Error(
      `PostgreSQL versions differ: Production ${source.majorVersion}, Test ${target.majorVersion}`,
    );
  }
}

export function assertSourceAccess(access: SourceAccess) {
  if (access.isSuperuser || access.canWrite) {
    throw new Error(
      "The Production account used for refresh must be read-only (see docs/DATABASE.md)",
    );
  }
  if (access.testUserCanConnect) {
    throw new Error(
      "The Test account can connect to Production. Revoke it first (see docs/DATABASE.md)",
    );
  }
}

/** Gọi ngay trước mỗi DROP DATABASE. `marker` = COMMENT hiện tại của DB. */
export function assertDroppable(
  database: string,
  productionDatabase: string,
  marker: string | null,
) {
  assertDisposableName(database, productionDatabase);
  if (marker !== MANAGED_MARKER) {
    throw new Error(
      `Refusing to drop "${database}": it was not created by db:refresh-test`,
    );
  }
}
