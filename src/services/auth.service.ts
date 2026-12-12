import { compare } from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import type { AppEnv } from "../config/env.js";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";

const issuer = "giftery-backend";
const audience = "giftery-dashboard";
const algorithm = "HS256";
// Use the same bcrypt cost as the seed, including when an account does not exist.
const dummyHash = "$2b$12$xgOaA9XjOwQNJRs7Xn8M7O8wPZjd8OOCOvT5039jw8m5B4pQlMRtC";

const publicUserSelect = { id: true, email: true, name: true, role: true } satisfies Prisma.AdminUserSelect;
export type DashboardUser = Prisma.AdminUserGetPayload<{ select: typeof publicUserSelect }>;

export function dashboardAuth(prisma: PrismaClient, env: Pick<AppEnv, "JWT_SECRET" | "JWT_EXPIRES_IN">) {
  const key = new TextEncoder().encode(env.JWT_SECRET);

  return {
    async login(email: string, password: string) {
      const account = await prisma.adminUser.findUnique({
        where: { email },
        select: { ...publicUserSelect, passwordHash: true },
      });
      const matches = await compare(password, account?.passwordHash ?? dummyHash);
      if (!account || !matches) return null;

      const { id, name, role } = account;
      const token = await new SignJWT({})
        .setProtectedHeader({ alg: algorithm, typ: "JWT" })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(id)
        .setIssuedAt()
        .setExpirationTime(env.JWT_EXPIRES_IN)
        .sign(key);
      return { token, user: { id, email: account.email, name, role } };
    },
    async authenticate(authorization: string | undefined) {
      const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
      if (!token) return null;
      const session = await jwtVerify(token, key, {
        algorithms: [algorithm], issuer, audience, typ: "JWT", requiredClaims: ["sub", "iat", "exp"],
      }).catch(() => null);
      if (!session?.payload.sub) return null;

      return prisma.adminUser.findUnique({ where: { id: session.payload.sub }, select: publicUserSelect });
    },
  };
}
