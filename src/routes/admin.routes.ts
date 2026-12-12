import { pipeline } from "node:stream/promises";
import { Router } from "express";
import type { AppEnv } from "../config/env.js";
import type { Storage } from "../config/storage.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { AdminRole } from "../generated/prisma/enums.js";
import { requireDashboardAuth, requireDashboardRole, type DashboardLocals } from "../middlewares/auth.middleware.js";
import { adminAssetDownload } from "../services/admin-asset.service.js";
import { getAdminDesign, listAdminDesigns, updateAdminReview } from "../services/admin-design.service.js";
import { createAdminShopeeMapping, listAdminShopeeMappings, updateAdminShopeeMapping } from "../services/admin-mapping.service.js";
import { dashboardAuth } from "../services/auth.service.js";
import { ApiError } from "../utils/api-error.js";
import { success } from "../utils/api-response.js";
import {
  adminCredentials, adminDesignFilters, adminMappingCreate, adminMappingUpdate, adminReviewUpdate, parseAdminInput,
} from "../validators/admin.validator.js";

export function adminRoutes(prisma: PrismaClient, env: AppEnv, storage: Storage) {
  const router = Router();
  const auth = dashboardAuth(prisma, env);

  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  router.post("/auth/login", async (request, response) => {
    const { email, password } = parseAdminInput(adminCredentials, request.body);
    const session = await auth.login(email, password);
    if (!session) throw new ApiError(401, "UNAUTHORIZED", "Email atau kata sandi tidak valid.");
    response.json(success(session));
  });

  router.use(requireDashboardAuth(auth));

  router.get<never, unknown, unknown, unknown, DashboardLocals>("/auth/me", (_request, response) => {
    response.json(success(response.locals.user));
  });

  router.get("/designs", async (request, response) => {
    const filters = parseAdminInput(adminDesignFilters, request.query);
    response.json(success(await listAdminDesigns(prisma, filters)));
  });

  router.get("/designs/:code", async (request, response) => {
    response.json(success(await getAdminDesign(prisma, request.params.code)));
  });

  router.get("/designs/:code/assets/:assetId/download", async (request, response) => {
    const { download, fileName, mimeType, sizeBytes } = await adminAssetDownload(
      prisma, env, storage, request.params.code, request.params.assetId,
    );
    if (download.type === "signed-url") {
      response.json(success({ url: download.url }));
      return;
    }
    response.attachment(fileName).type(mimeType).set("Content-Length", String(sizeBytes));
    await pipeline(download.stream, response);
  });

  router.patch<{ code: string }, unknown, unknown, unknown, DashboardLocals>("/designs/:code/review", async (request, response) => {
    const review = parseAdminInput(adminReviewUpdate, request.body);
    response.json(success(await updateAdminReview(prisma, request.params.code, response.locals.user.id, review)));
  });

  router.use("/shopee-mappings", requireDashboardRole(AdminRole.ADMIN));

  router.get("/shopee-mappings", async (_request, response) => {
    response.json(success(await listAdminShopeeMappings(prisma)));
  });

  router.post("/shopee-mappings", async (request, response) => {
    const mapping = parseAdminInput(adminMappingCreate, request.body);
    response.status(201).json(success(await createAdminShopeeMapping(prisma, mapping)));
  });

  router.patch("/shopee-mappings/:id", async (request, response) => {
    const mapping = parseAdminInput(adminMappingUpdate, request.body);
    response.json(success(await updateAdminShopeeMapping(prisma, request.params.id, mapping)));
  });

  return router;
}
