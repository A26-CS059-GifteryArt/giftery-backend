import { defineConfig } from "prisma/config";
import { databaseConnectionUrl, postgresUrl } from "./src/config/env.js";

const migrationUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: migrationUrl ? databaseConnectionUrl(postgresUrl.parse(migrationUrl), "prisma-cli") : undefined,
  },
});
