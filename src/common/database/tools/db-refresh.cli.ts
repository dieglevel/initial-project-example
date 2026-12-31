import { getConnection, parseDatabaseUrl } from "../database-target";
import { confirmDatabaseName, getOption, SafeLogger } from "./console";
import { refreshTestDatabase } from "./refresh-test-db";
import { parseRefreshData } from "./refresh-guards";
import { REAL_DATA_CONFIG, SANITIZE_CONFIG } from "./sanitize.config";

/** npm run db:refresh-test [-- --confirm=<tên DB Test>] */
async function main(logger: SafeLogger) {
  const { DATABASE_URL_PRODUCTION, DATABASE_URL_TEST } = process.env;
  // Cố ý không nhận POSTGRES_* cũ: tài khoản đó ghi được vào Production
  if (!DATABASE_URL_PRODUCTION || !DATABASE_URL_TEST) {
    throw new Error(
      "DATABASE_URL_PRODUCTION (read-only account) and DATABASE_URL_TEST are required. See docs/DATABASE.md",
    );
  }
  const source = parseDatabaseUrl(
    DATABASE_URL_PRODUCTION,
    "DATABASE_URL_PRODUCTION",
  );
  const target = getConnection("test", process.env);
  const allowRealData =
    parseRefreshData(process.env.DATABASE_REFRESH_DATA, target) === "real";
  const loginPassword = process.env.SANITIZE_LOGIN_PASSWORD;
  logger.addSecrets(source.password, target.password, loginPassword);

  await refreshTestDatabase({
    source,
    target,
    maintenanceDatabase: process.env.DATABASE_MAINTENANCE_DB || "postgres",
    sanitizeConfig: allowRealData ? REAL_DATA_CONFIG : SANITIZE_CONFIG,
    allowRealData,
    loginPassword,
    logger,
    confirm: () =>
      confirmDatabaseName(
        `This reads Production "${source.database}" and REPLACES all data in Test "${target.database}"${allowRealData ? " on this machine with REAL, unsanitized data" : ""}.`,
        target.database,
        getOption(process.argv.slice(2), "confirm"),
      ),
  });
  logger.info(
    allowRealData
      ? "Test contains real data: log in with your usual account"
      : loginPassword
        ? "Log in as user<id> with SANITIZE_LOGIN_PASSWORD"
        : "SANITIZE_LOGIN_PASSWORD is not set: existing accounts cannot log in",
  );
  logger.info("Next: npm run migration:run:test");
}

const logger = new SafeLogger();
main(logger).catch((error: Error) => {
  logger.error(error.message);
  process.exitCode = 1;
});
