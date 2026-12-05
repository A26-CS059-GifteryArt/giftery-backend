import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { AppEnv } from "./config/env.js";
import { handleError, notFound } from "./middlewares/error.middleware.js";
import { apiRouter } from "./routes/index.js";

export function createApp(env: AppEnv) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN }));
  app.use(express.json());
  app.use("/api/v1", apiRouter());
  app.use(notFound);
  app.use(handleError);
  return app;
}
