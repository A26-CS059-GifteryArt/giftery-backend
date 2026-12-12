import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { hash } from "bcryptjs";
import { SignJWT } from "jose";
import { createApp } from "../src/app.js";
import type { AppEnv } from "../src/config/env.js";
import { createStorage } from "../src/config/storage.js";
import type { PrismaClient } from "../src/generated/prisma/client.js";
import { AdminRole } from "../src/generated/prisma/enums.js";

const env: AppEnv = {
  NODE_ENV: "test", PORT: 4000, CORS_ORIGIN: "http://localhost:3000", DASHBOARD_CORS_ORIGIN: "http://localhost:3001",
  DATABASE_URL: "postgresql://localhost:5432/admin_test",
  JWT_SECRET: "jwt-signing-secret-only-for-dashboard-fixture",
  JWT_EXPIRES_IN: "12h", STORAGE_DRIVER: "local", LOCAL_STORAGE_DIR: ".storage",
};
const code = "GFT-A8K92M";
const password = "fixture-login-password";
const passwordHash = await hash(password, 4);

test("protects dashboard routes with current roles and scopes file IDs to the selected design", async () => {
  const user = { id: "usr_1", name: "Operator", email: "operator@gifteryart.id", role: AdminRole.OPERATOR };
  let role: AdminRole = user.role;
  const prisma = {
    adminUser: {
      findUnique: async ({ where, select }: { where: { id?: string; email?: string }; select: { passwordHash?: boolean } }) => {
        if (where.id !== user.id && where.email !== user.email) return null;
        return select.passwordHash ? { ...user, role, passwordHash } : { ...user, role };
      },
    },
    shopeeMapping: { findMany: async () => [] },
    design: { findUnique: async () => ({ assets: [] }) },
  } as unknown as PrismaClient;

  const server = createApp(env, prisma, createStorage(env)).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/v1/admin`;
    assert.equal((await fetch(base + "/designs")).status, 401);
    for (const invalidToken of ["unrecognized", await expiredFixtureToken(user.id)]) {
      assert.equal((await fetch(base + "/auth/me", { headers: { Authorization: `Bearer ${invalidToken}` } })).status, 401);
    }
    const login = await fetch(base + "/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:3001" },
      body: JSON.stringify({ email: user.email.toUpperCase(), password }),
    });
    assert.equal(login.status, 200);
    assert.equal(login.headers.get("access-control-allow-origin"), "http://localhost:3001");
    assert.equal(login.headers.get("cache-control"), "no-store");
    const { data } = await login.json();
    assert.deepEqual(data.user, user);

    const headers = { Authorization: `Bearer ${data.token}` };
    const me = await fetch(base + "/auth/me", { headers });
    assert.deepEqual((await me.json()).data, user);
    assert.equal((await fetch(base + "/shopee-mappings", { headers })).status, 403);
    const unrelated = await fetch(base + `/designs/${code}/assets/another-design/download`, { headers });
    assert.equal(unrelated.status, 404);
    assert.equal((await unrelated.json()).error.code, "ASSET_NOT_FOUND");

    role = AdminRole.ADMIN;
    assert.equal((await fetch(base + "/shopee-mappings", { headers })).status, 200);
    role = AdminRole.OPERATOR;
    assert.equal((await fetch(base + "/shopee-mappings", { headers })).status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

function expiredFixtureToken(userId: string) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("giftery-backend").setAudience("giftery-dashboard").setSubject(userId)
    .setIssuedAt(1).setExpirationTime(2).sign(new TextEncoder().encode(env.JWT_SECRET));
}

test("generates an asset-specific R2 signed GET with a 15-minute expiry", async () => {
  const storage = createStorage({
    ...env, STORAGE_DRIVER: "r2", R2_ACCOUNT_ID: "a".repeat(32), R2_ACCESS_KEY_ID: "test",
    R2_SECRET_ACCESS_KEY: "test", R2_BUCKET_NAME: "giftery-test",
  });
  const signed = await storage.download("designs/GFT-A8K92M/uv.png", "uv.png");
  assert.ok(signed.type === "signed-url");
  const url = new URL(signed.url);
  assert.ok(url.hostname.endsWith(".r2.cloudflarestorage.com"));
  assert.equal(url.pathname, "/designs/GFT-A8K92M/uv.png");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "900");
  assert.equal(url.searchParams.get("response-content-disposition"), 'attachment; filename="uv.png"');
  assert.ok(url.searchParams.has("X-Amz-Signature"));
});
