import type { IncomingMessage, ServerResponse } from "node:http";
import cors from "cors";
import express from "express";
import helmet, { type HelmetOptions } from "helmet";
import { loadEnv, type AppEnv } from "./config/env.js";
import { createPrisma } from "./config/prisma.js";
import { createStorage, type Storage } from "./config/storage.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { handleError, notFound } from "./middlewares/error.middleware.js";
import { apiRouter } from "./routes/index.js";

type HelmetFactory = (options?: Readonly<HelmetOptions>) => express.RequestHandler;

const createHelmet: HelmetFactory =
  typeof helmet === "function"
    ? (helmet as unknown as HelmetFactory)
    : (helmet as unknown as { default: HelmetFactory }).default;

export function createApp(env: AppEnv, prisma: PrismaClient, storage: Storage) {
  const app = express();
  app.disable("x-powered-by");
  app.use(createHelmet());
  const origins = env.DASHBOARD_CORS_ORIGIN ? [env.CORS_ORIGIN, env.DASHBOARD_CORS_ORIGIN] : [env.CORS_ORIGIN];
  app.use(cors({ origin: origins }));
  app.use(express.json());
  app.use("/api/v1", apiRouter(prisma, storage, env));
  app.use(notFound);
  app.use(handleError);
  return app;
}

let cachedApp: express.Express | undefined;

function getDefaultApp() {
  if (!cachedApp) {
    const env = loadEnv();
    const prisma = createPrisma(env.DATABASE_URL);
    const storage = createStorage(env);
    cachedApp = createApp(env, prisma, storage);
  }
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return getDefaultApp()(req, res);
}
