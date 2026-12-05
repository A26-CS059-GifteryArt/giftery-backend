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
