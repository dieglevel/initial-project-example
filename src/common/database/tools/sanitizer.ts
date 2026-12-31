import { randomBytes } from "crypto";
import type { Client } from "pg";
import { hashPassword } from "@/common/util/bcrypt.util";
import {
  EXCLUDE_DATA,
  KEEP,
  type SanitizeConfig,
  type SanitizeRule,
} from "./sanitize.config";

export interface ColumnInfo {
  table: string;
  column: string;
  type: string;
}

/** Các kiểu không chứa được văn bản tự do; mọi kiểu khác đều phải khai báo. */
const SAFE_TYPES = new Set([
  "smallint",
  "integer",
  "bigint",
  "numeric",
  "real",
  "double precision",
  "boolean",
  "date",
  "timestamp without time zone",
  "timestamp with time zone",
  "time without time zone",
  "time with time zone",
  "interval",
  "uuid",
  "enum",
]);
const EMAIL_PATTERN = "[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,}";

export const quoteIdentifier = (name: string) =>
  `"${name.replace(/"/g, '""')}"`;

export async function getColumns(client: Client): Promise<ColumnInfo[]> {
  const { rows } = await client.query<ColumnInfo>(`
    SELECT CASE WHEN n.nspname = 'public' THEN c.relname
                ELSE n.nspname || '.' || c.relname END AS "table",
           a.attname AS "column",
           CASE WHEN t.typtype = 'e' THEN 'enum' ELSE format_type(t.oid, NULL) END AS "type"
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid AND c.relkind IN ('r', 'p', 'm')
    JOIN pg_namespace n ON n.oid = c.relnamespace
      AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
    JOIN pg_type t ON t.oid = a.atttypid
    WHERE a.attnum > 0 AND NOT a.attisdropped
    ORDER BY 1, a.attnum`);
  return rows;
}

/** Cột có thể chứa dữ liệu nhạy cảm nhưng chưa ai phân loại. */
export function findUnclassifiedColumns(
  columns: ColumnInfo[],
  config: SanitizeConfig,
): string[] {
  return columns
    .filter(({ table, column, type }) => {
      const policy = config[table];
      if (policy === EXCLUDE_DATA || SAFE_TYPES.has(type)) return false;
      return !policy?.[column];
    })
    .map(({ table, column }) => `${table}.${column}`);
}

export function assertAllColumnsClassified(
  columns: ColumnInfo[],
  config: SanitizeConfig,
) {
  const missing = findUnclassifiedColumns(columns, config);
  if (missing.length > 0) {
    throw new Error(
      `Columns without a sanitization policy: ${missing.join(", ")}. Add them to sanitize.config.ts`,
    );
  }
}

export const getExcludedTables = (config: SanitizeConfig) =>
  Object.keys(config).filter((table) => config[table] === EXCLUDE_DATA);

/** Câu UPDATE cho các cột có thật trong DB (Production có thể chậm hơn code vài migration). */
export function buildSanitizeStatements(
  columns: ColumnInfo[],
  config: SanitizeConfig,
): string[] {
  const statements: string[] = [];
  for (const [table, policy] of Object.entries(config)) {
    if (policy === EXCLUDE_DATA) continue;
    const existing = new Set(
      columns.filter((c) => c.table === table).map((c) => c.column),
    );
    const rules = Object.entries(policy).filter(
      (entry): entry is [string, SanitizeRule] =>
        entry[1] !== KEEP && existing.has(entry[0]),
    );
    if (rules.length === 0) continue;

    const update = (entries: Array<[string, string]>) =>
      `UPDATE ${quoteIdentifier(table)} SET ${entries
        .map(([column, sql]) => {
          const name = quoteIdentifier(column);
          return `${name} = CASE WHEN ${name} IS NULL THEN NULL ELSE ${sql} END`;
        })
        .join(", ")}`;

    const uniqueRules = rules.filter(([, { unique }]) => unique);
    if (uniqueRules.length > 0) {
      statements.push(
        update(
          uniqueRules.map(([column]) => [
            column,
            `md5(current_setting('sanitize.salt') || ${quoteIdentifier(column)})`,
          ]),
        ),
      );
    }
    statements.push(update(rules.map(([column, { sql }]) => [column, sql])));
  }
  return statements;
}

/** Quét các cột được giữ lại, phòng khi có email lọt vào chỗ không ngờ. */
async function assertNoEmailsInKeptColumns(
  client: Client,
  columns: ColumnInfo[],
  config: SanitizeConfig,
) {
  for (const { table, column } of columns) {
    const policy = config[table];
    if (!policy || policy === EXCLUDE_DATA || policy[column] !== KEEP) continue;
    const { rowCount } = await client.query(
      `SELECT 1 FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)}::text ~ $1 LIMIT 1`,
      [EMAIL_PATTERN],
    );
    if (rowCount) {
      throw new Error(
        `Found an email address in kept column ${table}.${column}`,
      );
    }
  }
}

/** Chạy trong một transaction trên DB tạm. Không gọi hàm này với kết nối Production. */
export async function sanitizeDatabase(
  client: Client,
  config: SanitizeConfig,
  {
    loginPassword,
    allowRealData = false,
  }: { loginPassword?: string; allowRealData?: boolean } = {},
): Promise<number> {
  const columns = await getColumns(client);
  assertAllColumnsClassified(columns, config);
  const statements = buildSanitizeStatements(columns, config);

  await client.query("BEGIN");
  try {
    await client.query(
      `SELECT set_config('sanitize.salt', $1, true), set_config('sanitize.password_hash', $2, true)`,
      [
        randomBytes(32).toString("hex"),
        // Không đặt mật khẩu chung → hash ngẫu nhiên, không ai đăng nhập được
        await hashPassword(loginPassword || randomBytes(24).toString("hex")),
      ],
    );
    for (const statement of statements) await client.query(statement);

    for (const table of getExcludedTables(config)) {
      if (!columns.some((c) => c.table === table)) continue;
      const { rowCount } = await client.query(
        `SELECT 1 FROM ${quoteIdentifier(table)} LIMIT 1`,
      );
      if (rowCount) throw new Error(`Excluded table ${table} contains data`);
    }
    if (!allowRealData) {
      await assertNoEmailsInKeptColumns(client, columns, config);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  return statements.length;
}
