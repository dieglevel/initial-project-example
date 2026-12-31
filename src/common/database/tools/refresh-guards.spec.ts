import type { DatabaseConnection } from "../database-target";
import { confirmDatabaseName, SafeLogger } from "./console";
import {
  assertDroppable,
  assertRefreshConfig,
  assertServers,
  assertSourceAccess,
  MANAGED_MARKER,
  parseRefreshData,
} from "./refresh-guards";

const source: DatabaseConnection = {
  host: "db.example.com",
  port: 5432,
  user: "prod_ro",
  password: "one",
  database: "production",
  sslMode: "require",
};
const target: DatabaseConnection = {
  ...source,
  user: "test_app",
  password: "two",
  database: "app_test",
};

describe("refresh guards", () => {
  it("accepts isolated databases on the same server", () => {
    expect(() => assertRefreshConfig(source, target)).not.toThrow();
  });

  it.each<[string, Partial<DatabaseConnection>]>([
    ["same database", { database: "production" }],
    ["production-like name", { database: "production_test" }],
    ["name without test", { database: "defaultdb" }],
    ["same name on another server", { host: "other", database: "production" }],
    ["shared user", { user: "prod_ro" }],
    ["shared password", { password: "one" }],
    ["name too long", { database: `test_${"a".repeat(50)}` }],
  ])("rejects %s", (_name, override) => {
    expect(() =>
      assertRefreshConfig(source, { ...target, ...override }),
    ).toThrow();
  });

  it("detects the same live database behind different hostnames", () => {
    const live = { startedAt: "1.5", database: "app", majorVersion: 17 };
    expect(() => assertServers(live, live)).toThrow("same live database");
    expect(() =>
      assertServers(live, { ...live, database: "app_test" }),
    ).not.toThrow();
    expect(() =>
      assertServers(live, { startedAt: "2", database: "t", majorVersion: 16 }),
    ).toThrow("versions differ");
  });

  it("requires a read-only source account and an isolated test account", () => {
    const access = {
      isSuperuser: false,
      canWrite: false,
      testUserCanConnect: false,
    };
    expect(() => assertSourceAccess(access)).not.toThrow();
    expect(() =>
      assertSourceAccess({ ...access, testUserCanConnect: null }),
    ).not.toThrow();
    for (const override of [
      { isSuperuser: true },
      { canWrite: true },
      { testUserCanConnect: true },
    ]) {
      expect(() => assertSourceAccess({ ...access, ...override })).toThrow();
    }
  });

  it("drops only databases it created", () => {
    expect(() =>
      assertDroppable("app_test", "production", MANAGED_MARKER),
    ).not.toThrow();
    expect(() => assertDroppable("app_test", "production", null)).toThrow(
      "not created",
    );
    for (const name of ["production", "defaultdb", "postgres", "test_prod"]) {
      expect(() =>
        assertDroppable(name, "production", MANAGED_MARKER),
      ).toThrow();
    }
    // Production có tên bất thường vẫn được bảo vệ
    expect(() =>
      assertDroppable("live_test", "live_test", MANAGED_MARKER),
    ).toThrow();
  });
});

describe("real data mode", () => {
  it("is refused unless Test runs on this machine", () => {
    expect(parseRefreshData(undefined, target)).toBe("sanitized");
    expect(() => parseRefreshData("real", target)).toThrow("localhost");
    expect(() =>
      parseRefreshData("real", { ...target, host: "localhost.evil.com" }),
    ).toThrow("localhost");
    expect(parseRefreshData("real", { ...target, host: "127.0.0.1" })).toBe(
      "real",
    );
    expect(() => parseRefreshData("raw", target)).toThrow("must be");
  });
});

describe("confirmation", () => {
  it("needs the exact database name", async () => {
    await expect(
      confirmDatabaseName("", "production", "production", false),
    ).resolves.toBeUndefined();
    await expect(
      confirmDatabaseName("", "production", "yes", false),
    ).rejects.toThrow("does not match");
    await expect(
      confirmDatabaseName("", "production", undefined, false),
    ).rejects.toThrow("--confirm=production");
  });
});

describe("SafeLogger", () => {
  it("removes secrets and connection strings", () => {
    const logger = new SafeLogger();
    logger.addSecrets("p/w", "p/w-long", undefined, "");
    const output = logger.redact(
      "p/w-long p%2Fw postgresql://user:other@host/db failed",
    );
    expect(output).toBe("[redacted] [redacted] [redacted-url] failed");
  });
});
