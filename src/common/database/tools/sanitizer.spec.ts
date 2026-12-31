import { EXCLUDE_DATA, KEEP, type SanitizeConfig } from "./sanitize.config";
import {
  assertAllColumnsClassified,
  buildSanitizeStatements,
  type ColumnInfo,
  findUnclassifiedColumns,
  getExcludedTables,
} from "./sanitizer";

const columns: ColumnInfo[] = [
  { table: "account", column: "id", type: "integer" },
  { table: "account", column: "email", type: "character varying" },
  { table: "account", column: "role", type: "enum" },
  { table: "account", column: "phone", type: "character varying" },
  { table: "auth_tokens", column: "token", type: "text" },
  { table: "new-table", column: "payload", type: "jsonb" },
  { table: "new-table", column: "raw", type: "bytea" },
];
const config: SanitizeConfig = {
  auth_tokens: EXCLUDE_DATA,
  account: {
    email: { sql: `'user' || "id"`, unique: true },
    phone: { sql: "'0'" },
    removedColumn: { sql: "'x'" },
    role: KEEP,
  },
};

describe("sanitizer", () => {
  it("denies text-like columns that nobody classified", () => {
    expect(findUnclassifiedColumns(columns, config)).toEqual([
      "new-table.payload",
      "new-table.raw",
    ]);
    expect(() => assertAllColumnsClassified(columns, config)).toThrow(
      "new-table.payload",
    );
  });

  it("updates existing columns only, keeps NULL and avoids unique clashes", () => {
    const statements = buildSanitizeStatements(columns, config);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^UPDATE "account" SET "email" = .*md5\(/);
    expect(statements[0]).not.toContain("phone");
    expect(statements[1]).toBe(
      `UPDATE "account" SET "email" = CASE WHEN "email" IS NULL THEN NULL ELSE 'user' || "id" END, "phone" = CASE WHEN "phone" IS NULL THEN NULL ELSE '0' END`,
    );
  });

  it("lists tables whose data never leaves Production", () => {
    expect(getExcludedTables(config)).toEqual(["auth_tokens"]);
  });
});
