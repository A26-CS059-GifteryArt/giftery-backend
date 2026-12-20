import { Router } from "express";
import { z } from "zod";
import type { AppEnv } from "../config/env.js";
import type { Storage } from "../config/storage.js";
import { artworkUploadController } from "../controllers/upload.controller.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { ProductCategory } from "../generated/prisma/enums.js";
import { uploadArtwork } from "../middlewares/upload.middleware.js";
import { requestKeycapDraft } from "../services/ai-keycap.service.js";
import { getCatalogOptions, listShopeeMappings } from "../services/catalog.service.js";
import { failure, success } from "../utils/api-response.js";
import { designRoutes } from "./design.routes.js";

const categoryQuery = z.enum(ProductCategory).optional();

export function publicRoutes(prisma: PrismaClient, storage: Storage, env: AppEnv) {
  const router = Router();

  router.get("/health", async (_request, response) => {
    response.set("Cache-Control", "no-store");
    const [database, storageStatus] = await Promise.allSettled([
      prisma.$queryRaw`SELECT 1`,
      storage.check(),
    ]);

    if (database.status === "rejected") {
      response.status(503).json(failure("DATABASE_UNAVAILABLE", "Database belum dapat diakses."));
      return;
    }
    if (storageStatus.status === "rejected") {
      response.status(503).json(failure("STORAGE_UNAVAILABLE", "Penyimpanan belum dapat diakses."));
      return;
    }

    response.json(success({
      status: "ok",
      database: "connected",
      storageDriver: storage.driver,
      timestamp: new Date().toISOString(),
    }));
  });

  router.get("/catalog/options", async (_request, response) => {
    response.json(success(await getCatalogOptions(prisma)));
  });

  router.get("/catalog/shopee-mappings", async (request, response) => {
    const result = categoryQuery.safeParse(request.query.category);
    if (!result.success) {
      const message = "Kategori produk tidak valid.";
      response.status(422).json(failure("VALIDATION_ERROR", message, [{ field: "category", message }]));
      return;
    }

    response.json(success(await listShopeeMappings(prisma, result.data)));
  });

  router.post("/ai/keycap-draft", async (request, response) => {
    response.json(success(await requestKeycapDraft(prisma, env, request.body)));
  });

  router.post("/uploads/artwork", uploadArtwork, artworkUploadController(storage));
  router.use("/designs", designRoutes(prisma, storage, env));

  return router;
}
