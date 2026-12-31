import { execFileSync } from "child_process";
import { createDataSource } from "../create-data-source";
import { type DatabaseTarget, getConnection } from "../database-target";
import { confirmDatabaseName, getOption, SafeLogger } from "./console";

const MIGRATIONS_DIR = "src/common/database/migrations";

/** Production chỉ nhận migration đã commit, để luôn truy lại được đã chạy gì. */
function assertMigrationsCommitted() {
  const changes = execFileSync(
    "git",
    ["status", "--porcelain", "--", MIGRATIONS_DIR],
    { encoding: "utf8" },
  );
  if (changes.trim()) {
    throw new Error(
      `Uncommitted migrations, commit them first:\n${changes.trimEnd()}`,
    );
  }
}

/** npm run migration:run:test | migration:run:production [-- --confirm=<tên DB>] */
async function main(logger: SafeLogger) {
  const target = process.argv[2] as DatabaseTarget;
  if (target !== "test" && target !== "production") {
    throw new Error("Usage: migrate.cli.ts <test|production>");
  }
  const connection = getConnection(target, process.env);
  logger.addSecrets(connection.password);
  if (target === "production") assertMigrationsCommitted();

  const dataSource = createDataSource(connection, { withEntities: false });
  await dataSource.initialize();
  try {
    const [{ exists }] = await dataSource.query<Array<{ exists: boolean }>>(
      "SELECT to_regclass('public.migrations') IS NOT NULL AS exists",
    );
    const executed = exists
      ? await dataSource.query<Array<{ name: string }>>(
          "SELECT name FROM migrations",
        )
      : [];
    const executedNames = new Set(executed.map(({ name }) => name));
    const pending = dataSource.migrations
      .map((migration) => migration.name ?? migration.constructor.name)
      .filter((name) => !executedNames.has(name))
      // TypeORM chạy theo timestamp ở cuối tên
      .sort((a, b) => Number(a.slice(-13)) - Number(b.slice(-13)));

    logger.info(`Target: ${target} "${connection.database}"`);
    if (pending.length === 0) {
      logger.info("No migrations are pending");
      return;
    }
    logger.info(`Pending migrations:\n  ${pending.join("\n  ")}`);

    if (target === "production") {
      await confirmDatabaseName(
        `This changes the PRODUCTION database "${connection.database}". Make sure a recent backup exists and these migrations passed on Test.`,
        connection.database,
        getOption(process.argv.slice(3), "confirm"),
      );
    }
    const done = await dataSource.runMigrations();
    logger.info(`Applied ${done.length} migration(s)`);
  } finally {
    await dataSource.destroy();
  }
}

const logger = new SafeLogger();
main(logger).catch((error: Error) => {
  logger.error(error.message);
  process.exitCode = 1;
});
