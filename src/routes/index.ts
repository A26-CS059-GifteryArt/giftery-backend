import { Router } from "express";
import type { Storage } from "../config/storage.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { publicRoutes } from "./public.routes.js";

export function apiRouter(prisma: PrismaClient, storage: Storage) {
  const router = Router();
  router.use(publicRoutes(prisma, storage));
  return router;
}
