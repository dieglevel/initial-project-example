import "reflect-metadata";
import { DataSource } from "typeorm";
import { type DatabaseConnection, toPgOptions } from "./database-target";

/** DataSource cho CLI (chạy bằng ts-node từ thư mục gốc). Không bao giờ tự đồng bộ schema. */
export function createDataSource(
  connection: DatabaseConnection,
  { withEntities = true } = {},
) {
  const { user, ...options } = toPgOptions(connection);
  return new DataSource({
    type: "postgres",
    ...options,
    username: user,
    synchronize: false,
    dropSchema: false,
    migrationsRun: false,
    entities: withEntities ? ["src/**/*.entity.ts"] : [],
    migrations: ["src/common/database/migrations/*.ts"],
  });
}
