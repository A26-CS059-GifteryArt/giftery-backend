import type { RequestHandler } from "express";
import type { AdminRole } from "../generated/prisma/enums.js";
import type { dashboardAuth, DashboardUser } from "../services/auth.service.js";
import { ApiError } from "../utils/api-error.js";

export type DashboardLocals = { user: DashboardUser };

export function requireDashboardAuth(auth: ReturnType<typeof dashboardAuth>): RequestHandler {
  return async (request, response, next) => {
    const user = await auth.authenticate(request.get("Authorization"));
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Sesi tidak valid atau sudah berakhir.");
    response.locals.user = user;
    next();
  };
}

export function requireDashboardRole(...roles: AdminRole[]): RequestHandler {
  return (_request, response, next) => {
    const { user }: DashboardLocals = response.locals as DashboardLocals;
    if (!roles.includes(user.role)) throw new ApiError(403, "FORBIDDEN", "Peran pengguna tidak memiliki akses.");
    next();
  };
}
