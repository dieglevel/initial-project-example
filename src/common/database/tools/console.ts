import { createInterface } from "readline/promises";

/** Logger che mọi giá trị bí mật đã đăng ký, kể cả trong stderr của pg_dump. */
export class SafeLogger {
  private readonly secrets: string[] = [];

  addSecrets(...values: Array<string | undefined>) {
    for (const value of values) {
      if (!value) continue;
      this.secrets.push(value, encodeURIComponent(value));
    }
    // Chuỗi dài trước, để không che dở dang khi bí mật này chứa bí mật kia
    this.secrets.sort((a, b) => b.length - a.length);
  }

  redact(text: string) {
    const withoutUrls = text.replace(
      /postgres(?:ql)?:\/\/\S+/gi,
      "[redacted-url]",
    );
    return this.secrets.reduce(
      (result, secret) => result.split(secret).join("[redacted]"),
      withoutUrls,
    );
  }

  info(message: string) {
    console.log(`[${new Date().toISOString()}] ${this.redact(message)}`);
  }

  error(message: string) {
    console.error(
      `[${new Date().toISOString()}] ERROR ${this.redact(message)}`,
    );
  }
}

export const getOption = (args: string[], name: string) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

/** Bắt gõ đúng tên DB. Không có terminal (CI) thì phải truyền --confirm=<tên>. */
export async function confirmDatabaseName(
  message: string,
  expected: string,
  provided?: string,
  interactive = Boolean(process.stdin.isTTY),
): Promise<void> {
  let answer = provided;
  if (answer === undefined) {
    if (!interactive) {
      throw new Error(
        `Confirmation required: pass --confirm=${expected} when running without a terminal`,
      );
    }
    const prompt = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      answer = await prompt.question(
        `${message}\nType "${expected}" to continue: `,
      );
    } finally {
      prompt.close();
    }
  }
  if (answer.trim() !== expected) {
    throw new Error("Confirmation does not match the database name. Aborted.");
  }
}
