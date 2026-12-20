import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import type { AppEnv } from "../src/config/env.js";
import type { Storage } from "../src/config/storage.js";
import type { PrismaClient } from "../src/generated/prisma/client.js";

const colors = [
  { code: "PUTIH", name: "Putih", hex: "#FFFFFF" },
  { code: "BIRU", name: "Biru Royal", hex: "#2458E9" },
];

function mockEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/giftery",
    NODE_ENV: "test",
    PORT: 4000,
    CORS_ORIGIN: "http://localhost:3000",
    JWT_SECRET: "test-secret-that-is-at-least-32-chars",
    JWT_EXPIRES_IN: "12h",
    STORAGE_DRIVER: "local",
    LOCAL_STORAGE_DIR: ".storage",
    AI_REQUEST_TIMEOUT_MS: 2_000,
    ...overrides,
  };
}

function mockPrisma() {
  const logs: Record<string, unknown>[] = [];
  const prisma = {
    filamentColor: {
      findMany: async () => colors,
    },
    aiDraftLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = `log_${logs.length + 1}`;
        logs.push({ id, ...data });
        return { id };
      },
    },
  } as unknown as PrismaClient;
  return { prisma, logs };
}

const mockStorage = {
  driver: "local",
  check: async () => {},
  upload: async () => {},
  download: async () => { throw new Error("unused"); },
  read: async () => null,
  remove: async () => {},
} as unknown as Storage;

async function startServer(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

test("POST /api/v1/ai/keycap-draft forwards prompt, previousDraft, colors, and templates with bearer auth", async (t) => {
  let receivedAuth: string | undefined;
  let receivedBody: Record<string, unknown> | undefined;

  const aiServer = createServer(async (req, res) => {
    receivedAuth = req.headers.authorization;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    receivedBody = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      intent: "CREATE_KEYCAP_DESIGN",
      modelName: "groq-gpt-oss-120b",
      confidence: 0.92,
      summary: "Draf keycap ADAM.",
      draft: {
        text: "ADAM",
        fontName: "Rounded",
        size: "Sedang",
        baseColorHex: "#FFFFFF",
        letters: Array.from("ADAM", (character) => ({
          character,
          textColorHex: "#FFFFFF",
          bodyColorHex: "#2458E9",
          casingStyle: "Smooth",
        })),
      },
      clarifications: [],
    }));
  });
  const aiUrl = await startServer(aiServer);
  t.after(() => new Promise((resolve) => aiServer.close(resolve)));

  const { prisma, logs } = mockPrisma();
  const appServer = createServer(createApp(mockEnv({ AI_KEYCAP_API_URL: aiUrl, AI_KEYCAP_API_KEY: "secret-key" }), prisma, mockStorage));
  const baseUrl = await startServer(appServer);
  t.after(() => new Promise((resolve) => appServer.close(resolve)));

  const template = {
    id: "hi-biru",
    title: "HI biru",
    tone: "blue",
    tags: ["blue", "biru"],
    baseColorHex: "#FFFFFF",
    capColors: ["#2458E9"],
    casingStyle: "Smooth",
    size: "Sedang",
  };
  const response = await fetch(`${baseUrl}/api/v1/ai/keycap-draft`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: "Buatkan keycap ADAM biru",
      sessionContext: { previousDraft: null, templates: [template] },
    }),
  });
  assert.equal(response.status, 200);
  const json = await response.json() as { success: boolean; data: { aiDraftLogId: string; fallbackManual: boolean; intent: string; modelName: string; draft: { text: string } } };
  assert.equal(json.success, true);
  assert.equal(json.data.fallbackManual, false);
  assert.equal(json.data.intent, "CREATE_KEYCAP_DESIGN");
  assert.equal(json.data.modelName, "groq-gpt-oss-120b");
  assert.equal(json.data.draft.text, "ADAM");
  assert.equal(receivedAuth, "Bearer secret-key");
  assert.equal(receivedBody?.prompt, "Buatkan keycap ADAM biru");
  assert.deepEqual((receivedBody?.constraints as { colors: unknown; templates: unknown }).colors, colors);
  assert.deepEqual((receivedBody?.constraints as { colors: unknown; templates: unknown }).templates, [template]);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].usedFallback, false);
  assert.equal(logs[0].modelName, "groq-gpt-oss-120b");
});

test("POST /api/v1/ai/keycap-draft falls back when AI_KEYCAP_API_URL is unset", async (t) => {
  const { prisma, logs } = mockPrisma();
  const appServer = createServer(createApp(mockEnv(), prisma, mockStorage));
  const baseUrl = await startServer(appServer);
  t.after(() => new Promise((resolve) => appServer.close(resolve)));

  const response = await fetch(`${baseUrl}/api/v1/ai/keycap-draft`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "Buatkan ADAM", sessionContext: { previousDraft: null } }),
  });
  assert.equal(response.status, 200);
  const json = await response.json() as { success: boolean; data: { fallbackManual: boolean; draft: unknown } };
  assert.equal(json.success, true);
  assert.equal(json.data.fallbackManual, true);
  assert.equal(json.data.draft, null);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].usedFallback, true);
  assert.equal(logs[0].provider, "fallback-unconfigured");
});

test("POST /api/v1/ai/keycap-draft falls back on upstream 500 error", async (t) => {
  const aiServer = createServer((_req, res) => {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ detail: "boom" }));
  });
  const aiUrl = await startServer(aiServer);
  t.after(() => new Promise((resolve) => aiServer.close(resolve)));

  const { prisma, logs } = mockPrisma();
  const appServer = createServer(createApp(mockEnv({ AI_KEYCAP_API_URL: aiUrl }), prisma, mockStorage));
  const baseUrl = await startServer(appServer);
  t.after(() => new Promise((resolve) => appServer.close(resolve)));

  const response = await fetch(`${baseUrl}/api/v1/ai/keycap-draft`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "Buatkan ADAM" }),
  });
  assert.equal(response.status, 200);
  const json = await response.json() as { data: { fallbackManual: boolean } };
  assert.equal(json.data.fallbackManual, true);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].usedFallback, true);
});

test("POST /api/v1/ai/keycap-draft rejects empty prompt with 422", async (t) => {
  const { prisma, logs } = mockPrisma();
  const appServer = createServer(createApp(mockEnv(), prisma, mockStorage));
  const baseUrl = await startServer(appServer);
  t.after(() => new Promise((resolve) => appServer.close(resolve)));

  const response = await fetch(`${baseUrl}/api/v1/ai/keycap-draft`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "   " }),
  });
  assert.equal(response.status, 422);
  const json = await response.json() as { success: boolean; error: { code: string } };
  assert.equal(json.success, false);
  assert.equal(json.error.code, "VALIDATION_ERROR");
  assert.equal(logs.length, 0);
});
