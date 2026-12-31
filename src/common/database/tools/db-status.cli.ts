import { Client } from "pg";
import {
  type DatabaseConnection,
  type DatabaseTarget,
  getConnection,
  toPgOptions,
} from "../database-target";
import { SafeLogger } from "./console";

interface Status {
  version: string;
  size: string;
  lastMigration: string | null;
}

async function readStatus(connection: DatabaseConnection): Promise<Status> {
  const client = new Client({
    ...toPgOptions(connection),
    connectionTimeoutMillis: 10_000,
    options: "-c default_transaction_read_only=on -c statement_timeout=10000",
  });
  try {
    await client.connect();
    const { rows } = await client.query<Status & { hasMigrations: boolean }>(`
      SELECT current_setting('server_version') AS version,
             pg_size_pretty(pg_database_size(current_database())) AS size,
             to_regclass('public.migrations') IS NOT NULL AS "hasMigrations"`);
    const last = rows[0].hasMigrations
      ? await client.query<{ name: string }>(
          "SELECT name FROM migrations ORDER BY timestamp DESC LIMIT 1",
        )
      : null;
    return { ...rows[0], lastMigration: last?.rows[0]?.name ?? null };
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** npm run db:status — chỉ đọc. Không in host, user hay mật khẩu. */
async function main() {
  const logger = new SafeLogger();
  for (const target of ["production", "test"] as DatabaseTarget[]) {
    let connection: DatabaseConnection;
    try {
      connection = getConnection(target, process.env);
    } catch (error) {
      const { message } = error as Error;
      logger.info(`${target}: ${message}`);
      // Máy dev bình thường không có tài khoản Production
      if (target === "test" || !message.endsWith("is not set")) {
        process.exitCode = 1;
      }
      continue;
    }
    logger.addSecrets(connection.password, connection.user, connection.host);
    try {
      const status = await readStatus(connection);
      logger.info(
        `${target}: OK, database "${connection.database}", PostgreSQL ${status.version}, ${status.size}, last migration ${status.lastMigration ?? "none"}`,
      );
    } catch (error) {
      logger.error(`${target}: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }
}

void main();
