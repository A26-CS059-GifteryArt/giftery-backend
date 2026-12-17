import { Router } from "express";
import type { AppEnv } from "../config/env.js";
import type { Storage } from "../config/storage.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { adminRoutes } from "./admin.routes.js";
import { publicRoutes } from "./public.routes.js";

export function apiRouter(prisma: PrismaClient, storage: Storage, env: AppEnv) {
  const router = Router();
  router.use("/admin", adminRoutes(prisma, env, storage));
  router.use(publicRoutes(prisma, storage, env));
  return router;
}
