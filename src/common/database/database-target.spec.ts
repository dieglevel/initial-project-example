import {
  getConnection,
  isProductionName,
  isTestName,
  parseDatabaseUrl,
  resolveApplicationDatabase,
  resolveDatabase,
  toPgOptions,
} from "./database-target";

const PRODUCTION =
  "postgresql://prod_ro:s3cret-prod@db.example.com:21810/production";
const TEST = "postgresql://test_app:s3cret-test@db.example.com:21810/app_test";
const legacy = (database: string) => ({
  POSTGRES_HOST: "db.example.com",
  POSTGRES_PORT: "21810",
  POSTGRES_USER: "admin",
  POSTGRES_PASSWORD: "pw",
  POSTGRES_DB: database,
});

describe("database names", () => {
  it.each(["production", "prod", "app-prod", "PROD_app", "test_production"])(
    "%s is production, never test",
    (name) => {
      expect(isProductionName(name)).toBe(true);
      expect(isTestName(name)).toBe(false);
    },
  );
  it.each(["app_test", "test", "test-app"])("%s is test", (name) => {
    expect(isTestName(name)).toBe(true);
  });
  it.each(["defaultdb", "latest", "contest", "products"])(
    "%s is neither",
    (name) => {
      expect(isTestName(name)).toBe(false);
      expect(isProductionName(name)).toBe(false);
    },
  );
});

describe("parseDatabaseUrl", () => {
  it("decodes credentials and requires SSL for remote hosts", () => {
    expect(
      parseDatabaseUrl("postgres://a%40b:p%2Fw@DB.example.com/app_test", "X"),
    ).toEqual({
      host: "db.example.com",
      port: 5432,
      user: "a@b",
      password: "p/w",
      database: "app_test",
      sslMode: "require",
      sslRootCert: undefined,
    });
    expect(
      parseDatabaseUrl("postgres://a:b@localhost/app_test", "X").sslMode,
    ).toBe("disable");
  });

  it.each([
    "s3cret",
    "mysql://user:s3cret@host/db",
    "postgres://user:s3cret@host/",
    "postgres://user:s3cret@host/db?sslmode=prefer",
    "postgres://user:s3cret%ZZ@host/db",
  ])("rejects invalid input without leaking it", (url) => {
    let message = "";
    try {
      parseDatabaseUrl(url, "DATABASE_URL_TEST");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("DATABASE_URL_TEST");
    expect(message).not.toContain("s3cret");
  });

  it("verifies certificates only with verify-full", () => {
    const ssl = (mode: string) =>
      toPgOptions(parseDatabaseUrl(`${TEST}?sslmode=${mode}`, "X")).ssl;
    expect(ssl("disable")).toBe(false);
    expect(ssl("require")).toMatchObject({ rejectUnauthorized: false });
    expect(ssl("verify-full")).toMatchObject({ rejectUnauthorized: true });
  });
});

describe("database selection", () => {
  it("follows DATABASE_ENV", () => {
    const env = {
      DATABASE_URL_PRODUCTION: PRODUCTION,
      DATABASE_URL_TEST: TEST,
    };
    expect(
      resolveDatabase({ ...env, DATABASE_ENV: "test" }).connection.database,
    ).toBe("app_test");
    expect(
      resolveDatabase({ ...env, DATABASE_ENV: "production" }).connection
        .database,
    ).toBe("production");
    expect(() => resolveDatabase(env)).toThrow("DATABASE_ENV");
    expect(() => resolveDatabase({ ...env, DATABASE_ENV: "staging" })).toThrow(
      "DATABASE_ENV",
    );
  });

  it("rejects crossed or identical connections", () => {
    expect(() =>
      getConnection("test", { DATABASE_URL_TEST: PRODUCTION }),
    ).toThrow("production database");
    expect(() =>
      getConnection("production", { DATABASE_URL_PRODUCTION: TEST }),
    ).toThrow("test database");
    const url = "postgres://a:b@host/app";
    expect(() =>
      getConnection("test", {
        DATABASE_URL_TEST: url,
        DATABASE_URL_PRODUCTION: "postgres://c:d@HOST:5432/app",
      }),
    ).toThrow("same database");
  });

  it("keeps supporting POSTGRES_* without crossing targets", () => {
    expect(resolveDatabase(legacy("defaultdb")).target).toBe("test");
    expect(resolveDatabase(legacy("production")).target).toBe("production");
    expect(
      resolveDatabase({ ...legacy("app"), NODE_ENV: "production" }).target,
    ).toBe("production");
    expect(() => getConnection("test", legacy("production"))).toThrow(
      "DATABASE_URL_TEST is not set",
    );
    expect(() => getConnection("production", legacy("defaultdb"))).toThrow(
      "DATABASE_URL_PRODUCTION is not set",
    );
  });

  it("keeps development away from Production", () => {
    for (const env of [
      legacy("production"),
      { DATABASE_ENV: "production", DATABASE_URL_PRODUCTION: PRODUCTION },
    ]) {
      expect(() =>
        resolveApplicationDatabase({ ...env, NODE_ENV: "development" }),
      ).toThrow("Refusing");
      expect(
        resolveApplicationDatabase({ ...env, NODE_ENV: "production" }).target,
      ).toBe("production");
    }
  });
});
