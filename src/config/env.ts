import "dotenv/config";
import { resolve } from "node:path";
import { z } from "zod";

export const postgresUrl = z.url({ protocol: /^postgres(?:ql)?$/ });

export function databaseConnectionUrl(value: string, client: "pg" | "prisma-cli") {
  const url = new URL(value);
  if (!url.hostname.endsWith(".pooler.supabase.com") && !url.hostname.endsWith(".supabase.co")) {
    return value;
  }

  const params = url.searchParams;
  const certificate = params.get("sslrootcert") ?? params.get("sslcert")
    ?? resolve("prisma/certs/supabase-root-2021.crt");
  params.set("sslrootcert", certificate);
  if (client === "prisma-cli") {
    params.set("sslmode", "require");
    params.set("sslaccept", "strict");
    params.set("sslcert", certificate);
  } else {
    params.set("sslmode", "verify-full");
  }
  return url.href;
}

const databaseEnv = z.object({
  DATABASE_URL: postgresUrl,
  DIRECT_URL: postgresUrl.optional(),
});

const httpOrigin = z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin);
const optionalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);
const optionalHttpUrl = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, "")).optional(),
);
const optionalTimeoutMs = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.coerce.number().int().min(1_000).max(30_000).default(8_000),
);

const baseEnv = databaseEnv.extend({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: httpOrigin.default("http://localhost:3000"),
  DASHBOARD_CORS_ORIGIN: httpOrigin.optional(),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().min(1).default("12h"),
  AI_KEYCAP_API_URL: optionalHttpUrl,
  AI_KEYCAP_API_KEY: optionalString,
  AI_REQUEST_TIMEOUT_MS: optionalTimeoutMs,
});

const appEnv = z.discriminatedUnion("STORAGE_DRIVER", [
  baseEnv.extend({
    STORAGE_DRIVER: z.literal("local"),
    LOCAL_STORAGE_DIR: z.string().min(1).default(".storage"),
  }),
  baseEnv.extend({
    STORAGE_DRIVER: z.literal("r2"),
    LOCAL_STORAGE_DIR: z.string().min(1).optional(),
    R2_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/i),
    R2_ACCESS_KEY_ID: z.string().min(1),
    R2_SECRET_ACCESS_KEY: z.string().min(1),
    R2_BUCKET_NAME: z.string().min(1),
  }),
]);

export function loadEnv() {
  const parsed = appEnv.safeParse({ STORAGE_DRIVER: "local", ...process.env });
  if (!parsed.success) {
    const keys = parsed.error.issues.map(({ path }) => path.join("."));
    throw new Error(`Konfigurasi environment belum valid: ${keys.join(", ")}`);
  }
  return parsed.data;
}

export type AppEnv = ReturnType<typeof loadEnv>;
