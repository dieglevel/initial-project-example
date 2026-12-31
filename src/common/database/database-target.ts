import { readFileSync } from "fs";

/**
 * Chọn DB (Production / Test) từ biến môi trường và chặn các tổ hợp nguy hiểm.
 * Dùng chung cho app, TypeORM CLI và các lệnh db:*. Thông báo lỗi không bao giờ
 * chứa URL hay mật khẩu.
 */
export type DatabaseTarget = "production" | "test";
export type SslMode = "disable" | "require" | "verify-full";

export interface DatabaseConnection {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  sslMode: SslMode;
  sslRootCert?: string;
}

export interface ResolvedDatabase {
  target: DatabaseTarget;
  connection: DatabaseConnection;
}

export type Env = Record<string, string | undefined>;

const URL_VARIABLE = {
  production: "DATABASE_URL_PRODUCTION",
  test: "DATABASE_URL_TEST",
} as const satisfies Record<DatabaseTarget, string>;

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

export const isProductionName = (database: string) =>
  /(^|[^a-z])prod(uction)?([^a-z]|$)/i.test(database);

export const isTestName = (database: string) =>
  /(^|[^a-z])test([^a-z]|$)/i.test(database) && !isProductionName(database);

export function parseDatabaseUrl(
  value: string,
  variable: string,
): DatabaseConnection {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variable} is not a valid URL`);
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error(`${variable} must start with postgresql://`);
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  let user: string, password: string, database: string;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error(`${variable} contains invalid percent-encoding`);
  }
  if (!host || !user || !password || !database) {
    throw new Error(
      `${variable} must include host, user, password and database name`,
    );
  }

  const sslMode =
    url.searchParams.get("sslmode") ??
    (LOCAL_HOSTS.includes(host) ? "disable" : "require");
  if (!["disable", "require", "verify-full"].includes(sslMode)) {
    throw new Error(
      `${variable}: sslmode must be disable, require or verify-full`,
    );
  }

  return {
    host,
    port: Number(url.port || 5432),
    user,
    password,
    database,
    sslMode: sslMode as SslMode,
    sslRootCert: url.searchParams.get("sslrootcert") ?? undefined,
  };
}

export const isLocalConnection = ({ host }: DatabaseConnection) =>
  LOCAL_HOSTS.includes(host);

export const isSameDatabase = (a: DatabaseConnection, b: DatabaseConnection) =>
  a.host === b.host && a.port === b.port && a.database === b.database;

/** Cấu hình POSTGRES_* cũ: vẫn được hỗ trợ khi chưa đặt DATABASE_URL_*. */
function readLegacyConnection(env: Env): DatabaseConnection | null {
  if (!env.POSTGRES_HOST || !env.POSTGRES_DB) return null;
  return {
    host: env.POSTGRES_HOST.toLowerCase(),
    port: Number(env.POSTGRES_PORT || 5432),
    user: env.POSTGRES_USER ?? "",
    password: env.POSTGRES_PASSWORD ?? "",
    database: env.POSTGRES_DB,
    sslMode: "require",
  };
}

const legacyTarget = (env: Env, connection: DatabaseConnection) =>
  env.NODE_ENV === "production" || isProductionName(connection.database)
    ? "production"
    : "test";

/** Lấy kết nối cho đúng `target`; báo lỗi nếu cấu hình trỏ sang DB kia. */
export function getConnection(
  target: DatabaseTarget,
  env: Env,
): DatabaseConnection {
  const variable = URL_VARIABLE[target];
  const url = env[variable];
  const connection = url
    ? parseDatabaseUrl(url, variable)
    : readLegacyConnection(env);

  if (!connection || (!url && legacyTarget(env, connection) !== target)) {
    throw new Error(`${variable} is not set`);
  }
  if (target === "test" && isProductionName(connection.database)) {
    throw new Error("The Test connection points to a production database");
  }
  if (target === "production" && isTestName(connection.database)) {
    throw new Error("The Production connection points to a test database");
  }

  const otherVariable = URL_VARIABLE[target === "test" ? "production" : "test"];
  const otherUrl = env[otherVariable];
  if (
    otherUrl &&
    isSameDatabase(connection, parseDatabaseUrl(otherUrl, otherVariable))
  ) {
    throw new Error("Production and Test point to the same database");
  }
  return connection;
}

/** DB của tiến trình hiện tại: theo DATABASE_ENV, hoặc suy ra từ POSTGRES_*. */
export function resolveDatabase(env: Env): ResolvedDatabase {
  let target = env.DATABASE_ENV;
  if (!target) {
    const legacy = readLegacyConnection(env);
    if (!legacy) throw new Error("DATABASE_ENV must be production or test");
    target = legacyTarget(env, legacy);
  }
  if (target !== "production" && target !== "test") {
    throw new Error("DATABASE_ENV must be production or test");
  }
  return { target, connection: getConnection(target, env) };
}

/** Dùng khi app khởi động: dev / test không được mở kết nối tới Production. */
export function resolveApplicationDatabase(env: Env): ResolvedDatabase {
  const resolved = resolveDatabase(env);
  if (resolved.target === "production" && env.NODE_ENV !== "production") {
    throw new Error(
      "Refusing to use the Production database unless NODE_ENV=production",
    );
  }
  return resolved;
}

export function toPgOptions(connection: DatabaseConnection) {
  const { host, port, user, password, database, sslMode, sslRootCert } =
    connection;
  return {
    host,
    port,
    user,
    password,
    database,
    ssl:
      sslMode === "disable"
        ? (false as const)
        : {
            rejectUnauthorized: sslMode === "verify-full",
            ca: sslRootCert ? readFileSync(sslRootCert, "utf8") : undefined,
          },
  };
}
