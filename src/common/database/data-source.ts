import { createDataSource } from "./create-data-source";
import { getConnection } from "./database-target";

/**
 * Dùng cho TypeORM CLI (generate / revert) và chỉ trỏ tới Test.
 * Production chỉ chạy được qua `migration:run:production` (có xác nhận).
 */
export default createDataSource(getConnection("test", process.env));
