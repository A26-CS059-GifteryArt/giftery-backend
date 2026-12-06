import cors from "cors";
import express from "express";
import helmet, { type HelmetOptions } from "helmet";
import type { AppEnv } from "./config/env.js";
import type { Storage } from "./config/storage.js";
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
  app.use(cors({ origin: env.CORS_ORIGIN }));
  app.use(express.json());
  app.use("/api/v1", apiRouter(prisma, storage));
  app.use(notFound);
  app.use(handleError);
  return app;
}
