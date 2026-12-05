import "dotenv/config";
import { z } from "zod";

const postgresUrl = z.url({ protocol: /^postgres(?:ql)?$/ }).transform((value) => {
  const url = new URL(value);
  if (url.hostname.endsWith(".supabase.com") || url.hostname.endsWith(".supabase.co")) {
    if (!url.searchParams.has("sslmode")) {
      url.searchParams.set("sslmode", "require");
    }
  }
  return url.href;
});

const databaseEnv = z.object({
  DATABASE_URL: postgresUrl,
  DIRECT_URL: postgresUrl.optional(),
});

const appEnv = databaseEnv.extend({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.httpUrl().transform((value) => new URL(value).origin).default("http://localhost:3000"),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().min(1).default("12h"),
});

export function loadEnv() {
  const parsed = appEnv.safeParse(process.env);
  if (!parsed.success) {
    const keys = parsed.error.issues.map(({ path }) => path.join("."));
    throw new Error(`Konfigurasi environment belum valid: ${keys.join(", ")}`);
  }
  return parsed.data;
}

export type AppEnv = ReturnType<typeof loadEnv>;
