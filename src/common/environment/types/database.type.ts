import { registerAs } from "@nestjs/config";
import { resolveApplicationDatabase } from "@/common/database/database-target";

/** DB app dùng: theo DATABASE_ENV + DATABASE_URL_*, hoặc POSTGRES_* cũ. */
export const databaseConfig = registerAs("database", () =>
  resolveApplicationDatabase(process.env),
);
