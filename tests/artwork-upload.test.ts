import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import sharp from "sharp";
import { createApp } from "../src/app.js";
import type { AppEnv } from "../src/config/env.js";
import { createPrisma } from "../src/config/prisma.js";
import { MAX_ARTWORK_BYTES } from "../src/config/production-rules.js";
import { createStorage, type Storage } from "../src/config/storage.js";

const directory = await mkdtemp(join(tmpdir(), "giftery-test-artwork-"));
const env: AppEnv = {
  NODE_ENV: "test",
  PORT: 4000,
  CORS_ORIGIN: "http://localhost:3000",
  DATABASE_URL: "postgresql://localhost:5432/artwork_test",
  JWT_SECRET: "test fixture with no external services",
  JWT_EXPIRES_IN: "12h",
  STORAGE_DRIVER: "local",
  LOCAL_STORAGE_DIR: directory,
};

const prisma = createPrisma(env.DATABASE_URL);
const storage = createStorage(env);
const server = createApp(env, prisma, storage).listen(0, "127.0.0.1");
await once(server, "listening");

function artworkUrl(activeServer: typeof server) {
  const address = activeServer.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}/api/v1/uploads/artwork`;
}

const endpoint = artworkUrl(server);

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
  await rm(directory, { recursive: true, force: true });
});

const fills = ["#2458E9", "#F97316", "#000000", "#ED91AA", "#34A853", "#FFFFFF"];

function svg(numberOfColors: number) {
  const rectangles = fills.slice(0, numberOfColors).map((color, index) =>
    `<rect x="${index * 40}" width="40" height="40" fill="${color}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${numberOfColors * 40}" height="40">${rectangles.join("")}</svg>`;
}

function form(data: string | Buffer, mimeType: string, fileName: string, removeWhiteBg?: string) {
  const body = new FormData();
  const blob = new Blob([typeof data === "string" ? data : Uint8Array.from(data)], { type: mimeType });
  body.append("file", blob, fileName);
  if (removeWhiteBg !== undefined) body.append("removeWhiteBg", removeWhiteBg);
  return body;
}

test("returns a token that refers to the original uploaded artwork", async () => {
  const data = await sharp(Buffer.from(svg(4))).png().toBuffer();
  const response = await fetch(endpoint, { method: "POST", body: form(data, "image/png", "four.png") });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const result = await response.json();
  assert.equal(result.success, true);
  assert.match(result.data.uploadToken, /^tmp_art_[0-9a-f]{32}$/);
  assert.equal(result.data.fileName, "four.png");
  assert.equal(result.data.mimeType, "image/png");
  assert.equal(result.data.sizeBytes, data.byteLength);
  assert.equal(result.data.widthPx, 160);
  assert.equal(result.data.heightPx, 40);
  assert.equal(result.data.detectedColorCount, 4);
  assert.equal(result.data.eligibleFor3D, true);
  assert.equal(result.data.recommendedCategory, "CLICKER_3D");
  assert.deepEqual(await readFile(join(directory, "uploads", "artwork", result.data.uploadToken)), data);
});

test("returns 200 with UV guidance for more than four colors", async () => {
  const response = await fetch(endpoint, {
    method: "POST",
    body: form(svg(6), "image/svg+xml", "six.svg", "false"),
  });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.detectedColorCount, 6);
  assert.equal(data.dominantColors.length, 6);
  assert.equal(data.eligibleFor3D, false);
  assert.equal(data.recommendedCategory, "CLICKER_2D_UV");
  assert.match(data.warningMessage, /6 warna/);

  const defaultFlag = await fetch(endpoint, {
    method: "POST",
    body: form(svg(6), "image/svg+xml", "six.svg"),
  });
  assert.equal(defaultFlag.status, 200);
  assert.equal((await defaultFlag.json()).data.detectedColorCount, 5);
});

test("accepts exactly 5 MiB and rejects one byte over the limit", async () => {
  const exactly = svg(4).padEnd(MAX_ARTWORK_BYTES);
  const valid = await fetch(endpoint, { method: "POST", body: form(exactly, "image/svg+xml", "max.svg") });
  assert.equal(valid.status, 200);
  assert.equal((await valid.json()).data.sizeBytes, MAX_ARTWORK_BYTES);

  const oversized = await fetch(endpoint, { method: "POST", body: form(exactly + " ", "image/svg+xml", "over.svg") });
  assert.equal(oversized.status, 400);
  assert.equal((await oversized.json()).error.code, "INVALID_FILE");
});

test("rejects missing, mismatched, and corrupt files and an invalid flag", async () => {
  const unexpectedField = form(svg(4), "image/svg+xml", "logo.svg");
  unexpectedField.set("unknown", "true");
  for (const body of [
    new FormData(),
    unexpectedField,
    form(svg(4), "image/png", "mismatch.png"),
    form("<svg>", "image/svg+xml", "broken.svg"),
    form('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><image href="logo.png"/></svg>', "image/svg+xml", "linked.svg"),
    form(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png", "truncated.png"),
  ]) {
    const response = await fetch(endpoint, { method: "POST", body });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "INVALID_FILE");
  }
  const response = await fetch(endpoint, { method: "POST", body: form(svg(4), "image/svg+xml", "logo.svg", "yes") });
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("returns 503 without a token when storage fails", async () => {
  const unavailable: Storage = {
    ...storage,
    upload: async () => { throw new Error("storage failure simulated"); },
  };
  const failingServer = createApp(env, prisma, unavailable).listen(0, "127.0.0.1");
  await once(failingServer, "listening");

  try {
    const response = await fetch(artworkUrl(failingServer), {
      method: "POST",
      body: form(svg(4), "image/svg+xml", "valid.svg"),
    });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error.code, "STORAGE_UNAVAILABLE");
    assert.equal(body.data, undefined);
  } finally {
    await new Promise<void>((resolve) => failingServer.close(() => resolve()));
  }
});
