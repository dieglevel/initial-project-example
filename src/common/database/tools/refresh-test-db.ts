import { spawn } from "child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { Client } from "pg";
import { type DatabaseConnection, toPgOptions } from "../database-target";
import type { SafeLogger } from "./console";
import {
  assertDisposableName,
  assertDroppable,
  assertRefreshConfig,
  assertServers,
  assertSourceAccess,
  getStagingName,
  MANAGED_MARKER,
  type ServerIdentity,
  type SourceAccess,
} from "./refresh-guards";
import type { SanitizeConfig } from "./sanitize.config";
import {
  assertAllColumnsClassified,
  getColumns,
  getExcludedTables,
  quoteIdentifier,
  sanitizeDatabase,
} from "./sanitizer";

const TEMP_PREFIX = "db-refresh-";
/** Số bất kỳ nhưng cố định: hai lần refresh không chạy chồng lên nhau */
const LOCK_KEY = 794_201_612;
const CONNECT_TIMEOUT_MS = 15_000;

export interface RefreshOptions {
  source: DatabaseConnection;
  target: DatabaseConnection;
  /** DB có sẵn trên server Test để chạy CREATE / DROP DATABASE */
  maintenanceDatabase: string;
  sanitizeConfig: SanitizeConfig;
  loginPassword?: string;
  /** Chỉ bật khi Test nằm trên localhost (xem parseRefreshData) */
  allowRealData?: boolean;
  logger: SafeLogger;
  confirm: () => Promise<void>;
}

async function connect(
  connection: DatabaseConnection,
  readOnly = false,
): Promise<Client> {
  const client = new Client({
    ...toPgOptions(connection),
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    options: readOnly ? "-c default_transaction_read_only=on" : undefined,
  });
  // Mất kết nối khi đang rảnh: lỗi sẽ hiện ở câu truy vấn kế tiếp
  client.on("error", () => undefined);
  await client.connect();
  return client;
}

/** Mật khẩu chỉ truyền qua biến môi trường, không nằm trong tham số lệnh. */
function runPgTool(
  tool: "pg_dump" | "pg_restore" | "psql",
  args: string[],
  connection: DatabaseConnection | null,
  { readOnly = false } = {},
): Promise<string> {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH };
  if (connection) {
    Object.assign(env, {
      PGHOST: connection.host,
      PGPORT: String(connection.port),
      PGUSER: connection.user,
      PGPASSWORD: connection.password,
      PGDATABASE: connection.database,
      PGSSLMODE: connection.sslMode,
      PGCONNECT_TIMEOUT: String(CONNECT_TIMEOUT_MS / 1000),
      ...(connection.sslRootCert && { PGSSLROOTCERT: connection.sslRootCert }),
      ...(readOnly && { PGOPTIONS: "-c default_transaction_read_only=on" }),
    });
  }
  return new Promise((resolve, reject) => {
    const child = spawn(tool, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (error) =>
      reject(new Error(`Cannot run ${tool}: ${error.message}`)),
    );
    child.on("close", (code, signal) =>
      code === 0
        ? resolve(stdout)
        : reject(
            new Error(
              `${tool} failed (${signal ?? `exit ${code}`}): ${stderr.trim().slice(0, 2000)}`,
            ),
          ),
    );
  });
}

async function getIdentity(client: Client): Promise<ServerIdentity> {
  const { rows } = await client.query<ServerIdentity>(`
    SELECT extract(epoch FROM pg_postmaster_start_time())::text AS "startedAt",
           current_database() AS "database",
           current_setting('server_version_num')::int / 10000 AS "majorVersion"`);
  return rows[0];
}

async function getSourceAccess(
  client: Client,
  testUser: string,
): Promise<SourceAccess> {
  const { rows } = await client.query<SourceAccess>(
    `SELECT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS "isSuperuser",
            has_database_privilege(current_database(), 'CREATE')
            OR EXISTS (
              SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.relkind IN ('r', 'p') AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
                AND has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
            ) AS "canWrite",
            (SELECT has_database_privilege(oid, current_database(), 'CONNECT')
             FROM pg_roles WHERE rolname = $1) AS "testUserCanConnect"`,
    [testUser],
  );
  return rows[0];
}

async function assertToolVersion(majorVersion: number) {
  for (const tool of ["pg_dump", "pg_restore", "psql"] as const) {
    const output = await runPgTool(tool, ["--version"], null);
    const version = Number(/\) (\d+)/.exec(output)?.[1]);
    if (!(version >= majorVersion)) {
      throw new Error(
        `${tool} ${version} is older than the server (${majorVersion}). Install PostgreSQL ${majorVersion} client tools`,
      );
    }
  }
}

/** Trả về số bảng có trong bản sao lưu. */
async function verifyBackup(file: string): Promise<number> {
  const { size } = await stat(file);
  if (size === 0) throw new Error("The backup file is empty");
  const list = await runPgTool("pg_restore", ["--list", file], null);
  const tables = list.match(/^\d+; \d+ \d+ TABLE (?!DATA|ATTACH)/gm)?.length;
  if (!tables) throw new Error("The backup contains no tables");
  return tables;
}

/**
 * Aiven gắn thêm thuộc tính riêng `pg_attver` vào từng cột; Postgres thường
 * không hiểu và sẽ dừng. Chỉ bỏ những dòng chứa đúng thuộc tính này.
 */
export const removeAivenOptions = (sql: string) =>
  sql.replace(
    /^ALTER TABLE ONLY .+ ALTER COLUMN .+ SET \(pg_attver=\d+\);\n/gm,
    "",
  );

/** Cấu trúc bảng → dữ liệu → chỉ mục và khóa ngoại; mỗi phần một transaction. */
async function restoreBackup(backup: string, target: DatabaseConnection) {
  const schemaFile = `${backup}.schema.sql`;
  const common = ["--no-owner", "--no-privileges"];
  await runPgTool(
    "pg_restore",
    [...common, "--section=pre-data", `--file=${schemaFile}`, backup],
    null,
  );
  const schema = await readFile(schemaFile, "utf8");
  await writeFile(schemaFile, removeAivenOptions(schema));
  await runPgTool(
    "psql",
    [
      "--no-psqlrc",
      "--quiet",
      "--no-password",
      "--single-transaction",
      "--set=ON_ERROR_STOP=1",
      `--file=${schemaFile}`,
    ],
    target,
  );
  for (const section of ["data", "post-data"]) {
    await runPgTool(
      "pg_restore",
      [
        ...common,
        "--exit-on-error",
        "--single-transaction",
        "--no-password",
        `--section=${section}`,
        `--dbname=${target.database}`,
        backup,
      ],
      target,
    );
  }
}

async function verifyRestored(client: Client, expectedTables: number) {
  const { rows } = await client.query<{ tables: number; invalid: number }>(`
    SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE c.relkind IN ('r', 'p') AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_') AS tables,
           (SELECT count(*)::int FROM pg_constraint WHERE NOT convalidated)
           + (SELECT count(*)::int FROM pg_index WHERE NOT indisvalid) AS invalid`);
  const { tables, invalid } = rows[0];
  if (tables !== expectedTables) {
    throw new Error(`Restored ${tables} tables, expected ${expectedTables}`);
  }
  if (invalid > 0) throw new Error(`${invalid} invalid constraints or indexes`);
}

async function databaseState(admin: Client, database: string) {
  const { rows } = await admin.query<{ marker: string | null }>(
    `SELECT shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname = $1`,
    [database],
  );
  return rows[0] as { marker: string | null } | undefined;
}

/** Nơi DUY NHẤT chạy DROP DATABASE. */
async function dropIfExists(
  admin: Client,
  database: string,
  productionDatabase: string,
) {
  const state = await databaseState(admin, database);
  if (!state) return;
  assertDroppable(database, productionDatabase, state.marker);
  // FORCE: ngắt các kết nối đang mở rồi xóa, trong cùng một lệnh
  await admin.query(`DROP DATABASE ${quoteIdentifier(database)} WITH (FORCE)`);
}

/** Bản sao lưu còn sót nếu lần trước bị kill -9 (chỉ gọi khi đã giữ khóa). */
async function removeStaleBackups() {
  for (const name of await readdir(tmpdir())) {
    if (!name.startsWith(TEMP_PREFIX)) continue;
    const path = join(tmpdir(), name);
    const { uid } = await stat(path);
    if (uid === process.getuid?.()) {
      await rm(path, { recursive: true, force: true });
    }
  }
}

/**
 * Dựng bản sao trong DB tạm `<test>_refreshing`, làm sạch ở đó, rồi mới đổi tên
 * thành Test. Lỗi ở bất kỳ bước nào trước bước tráo → Test cũ còn nguyên, DB tạm
 * (có thể còn dữ liệu thật) bị xóa.
 */
export async function refreshTestDatabase(options: RefreshOptions) {
  const { source, target, sanitizeConfig, logger } = options;
  const production = source.database;
  const staging = getStagingName(target.database);

  assertRefreshConfig(source, target);
  assertDisposableName(staging, production);

  let interrupted = false;
  const onSignal = () => {
    interrupted = true;
    logger.error("Interrupted: cleaning up, please wait");
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  let stepNumber = 0;
  const step = async <T>(name: string, action: () => Promise<T>) => {
    if (interrupted) throw new Error("Interrupted by user");
    const label = `[${++stepNumber}] ${name}`;
    const startedAt = Date.now();
    logger.info(`${label}...`);
    const result = await action();
    logger.info(`${label}: done (${Date.now() - startedAt} ms)`);
    return result;
  };

  let sourceClient: Client | undefined;
  let admin: Client | undefined;
  let stagingClient: Client | undefined;
  let tempDir: string | undefined;
  let locked = false;
  let stagingTouched = false;

  try {
    admin = await step(
      "Check connections, versions and permissions",
      async () => {
        sourceClient = await connect(source, true);
        const adminClient = await connect({
          ...target,
          database: options.maintenanceDatabase,
        });
        admin = adminClient;

        const sourceIdentity = await getIdentity(sourceClient);
        assertServers(sourceIdentity, {
          ...(await getIdentity(adminClient)),
          database: target.database,
        });
        assertSourceAccess(await getSourceAccess(sourceClient, target.user));
        await assertToolVersion(sourceIdentity.majorVersion);
        // Phát hiện cột chưa phân loại trước khi dữ liệu rời khỏi Production
        assertAllColumnsClassified(
          await getColumns(sourceClient),
          sanitizeConfig,
        );
        const current = await databaseState(adminClient, target.database);
        if (current) {
          assertDroppable(target.database, production, current.marker);
        }
        await sourceClient.end();
        sourceClient = undefined;
        return adminClient;
      },
    );
    const adminClient = admin;

    const { rows } = await adminClient.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1) AS locked",
      [LOCK_KEY],
    );
    if (!rows[0].locked) throw new Error("Another refresh is already running");
    locked = true;

    await options.confirm();

    await removeStaleBackups();
    // mkdtemp tạo thư mục quyền 0700: chỉ người chạy lệnh đọc được
    tempDir = await mkdtemp(join(tmpdir(), TEMP_PREFIX));
    const backup = join(tempDir, "production.dump");

    await step("Back up Production (read-only)", () =>
      runPgTool(
        "pg_dump",
        [
          "--format=custom",
          "--no-owner",
          "--no-privileges",
          "--no-password",
          ...getExcludedTables(sanitizeConfig).map(
            (table) => `--exclude-table-data=public.${quoteIdentifier(table)}`,
          ),
          `--file=${backup}`,
        ],
        source,
        { readOnly: true },
      ),
    );
    const tableCount = await step("Verify the backup", () =>
      verifyBackup(backup),
    );

    await step(`Create an empty staging database "${staging}"`, async () => {
      await dropIfExists(adminClient, staging, production);
      const name = quoteIdentifier(staging);
      await adminClient.query(`CREATE DATABASE ${name} TEMPLATE template0`);
      stagingTouched = true;
      await adminClient.query(
        `COMMENT ON DATABASE ${name} IS '${MANAGED_MARKER}'`,
      );
      await adminClient.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC`);
    });

    const stagingConnection = { ...target, database: staging };
    await step("Restore the backup into staging", () =>
      restoreBackup(backup, stagingConnection),
    );
    await step("Delete the backup file", async () => {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    });

    const client = await connect(stagingConnection);
    stagingClient = client;
    await step(`Verify the restored schema (${tableCount} tables)`, () =>
      verifyRestored(client, tableCount),
    );
    await step(
      options.allowRealData
        ? "Neutralize file paths (keeping real data)"
        : "Sanitize sensitive data",
      () =>
        sanitizeDatabase(client, sanitizeConfig, {
          loginPassword: options.loginPassword,
          allowRealData: options.allowRealData,
        }),
    );
    await step("Remove old row versions and update statistics", async () => {
      // FULL ghi lại toàn bộ bảng: giá trị gốc không còn nằm trong file dữ liệu
      await client.query("VACUUM (FULL, ANALYZE)");
      await verifyRestored(client, tableCount);
    });
    await client.end();
    stagingClient = undefined;

    await step(`Replace "${target.database}" with staging`, async () => {
      await dropIfExists(adminClient, target.database, production);
      await adminClient.query(
        `ALTER DATABASE ${quoteIdentifier(staging)} RENAME TO ${quoteIdentifier(target.database)}`,
      );
      stagingTouched = false;
    });
    logger.info(`Test database "${target.database}" is ready`);
  } finally {
    const cleanup = async (name: string, action: () => Promise<unknown>) => {
      try {
        await action();
      } catch (error) {
        logger.error(`Cleanup failed (${name}): ${(error as Error).message}`);
      }
    };
    if (tempDir) {
      const path = tempDir;
      await cleanup(`delete ${path}`, () =>
        rm(path, { recursive: true, force: true }),
      );
    }
    await cleanup("close connections", async () => {
      await sourceClient?.end();
      await stagingClient?.end();
    });
    if (admin) {
      const adminClient = admin;
      if (stagingTouched) {
        await cleanup(`drop ${staging}, it may contain real data`, () =>
          dropIfExists(adminClient, staging, production),
        );
      }
      if (locked) {
        await cleanup("release lock", () =>
          adminClient.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]),
        );
      }
      await cleanup("close admin connection", () => adminClient.end());
    }
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}
