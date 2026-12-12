import { Router } from "express";
import type { AppEnv } from "../config/env.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { requireDashboardAuth, type DashboardLocals } from "../middlewares/auth.middleware.js";
import { dashboardAuth } from "../services/auth.service.js";
import { ApiError } from "../utils/api-error.js";
import { success } from "../utils/api-response.js";
import { adminCredentials, parseAdminInput } from "../validators/admin.validator.js";

export function adminRoutes(prisma: PrismaClient, env: AppEnv) {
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

  return router;
}
