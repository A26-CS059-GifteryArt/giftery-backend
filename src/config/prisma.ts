import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { databaseConnectionUrl } from "./env.js";

export function createPrisma(connectionString: string) {
  const adapter = new PrismaPg({
    connectionString: databaseConnectionUrl(connectionString, "pg"),
    connectionTimeoutMillis: 5_000,
  });
  return new PrismaClient({ adapter });
}
