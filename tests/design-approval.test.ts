import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import sharp from "sharp";
import { createApp } from "../src/app.js";
import type { AppEnv } from "../src/config/env.js";
import type { Storage } from "../src/config/storage.js";
import type { Prisma, PrismaClient } from "../src/generated/prisma/client.js";
import { approveDesign, lookupDesign } from "../src/services/design.service.js";

const keycap = {
  category: "PUZZLE_KEYCAP", text: "A", fontName: "Sans", size: "Sedang", baseColorHex: "#FFFFFF",
  letters: [{ character: "A", textColorHex: "#000000", bodyColorHex: "#FCC7D5", casingStyle: "Smooth" }],
};
// Minimal ZIP fixture with the three entries emitted by the frontend 3MF exporter.
const model = Buffer.from(`
UEsDBBQAAAAAAAAAIQDHHBc8CAAAAAgAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbDxUeXBlcy8+
UEsDBBQAAAAAAAAAIQCC2RzVEAAAABAAAAALAAAAX3JlbHMvLnJlbHM8UmVsYXRpb25zaGlwcy8+
UEsDBBQAAAAAAAAAIQABH49bNQAAADUAAAAQAAAAM0QvM2Rtb2RlbC5tb2RlbDxtb2RlbCB1bml0
PSJtaWxsaW1ldGVyIj48cmVzb3VyY2VzLz48YnVpbGQvPjwvbW9kZWw+UEsBAhQDFAAAAAAAAAAh
AMccFzwIAAAACAAAABMAAAAAAAAAAAAAAIABAAAAAFtDb250ZW50X1R5cGVzXS54bWxQSwECFAMU
AAAAAAAAACEAgtkc1RAAAAAQAAAACwAAAAAAAAAAAAAAgAE5AAAAX3JlbHMvLnJlbHNQSwECFAMU
AAAAAAAAACEAAR+PWzUAAAA1AAAAEAAAAAAAAAAAAAAAgAFyAAAAM0QvM2Rtb2RlbC5tb2RlbFBL
BQYAAAAAAwADALgAAADVAAAAAAA=
`, "base64");
const preview = await sharp({ create: { width: 8, height: 8, channels: 3, background: "white" } }).png().toBuffer();
const files = { model3mf: { buffer: model, mimetype: "model/3mf" }, previewPng: { buffer: preview, mimetype: "image/png" } };
type DesignData = Prisma.DesignUncheckedCreateInput;

function approvalFixture(outcome: "storage-error" | "db-error" | "ack-error") {
  const assets = new Map<string, Buffer>();
  let writeAttempts = 0;
  let committed: DesignData | undefined;
  const storage: Storage = {
    driver: "local",
    check: async () => {},
    upload: async (key, bytes) => {
      assets.set(key, bytes);
      if (++writeAttempts === 2 && outcome === "storage-error") throw Error("storage acknowledgement lost");
    },
    download: async () => { throw Error("unused test operation"); },
    read: async (key) => assets.get(key) ?? null,
    remove: async (key) => { assets.delete(key); },
  };
  const currentMapping = {
    id: "mapping", variantKey: "KEYCAP_1", variantLabel: "Keycap 1 Huruf",
    priceIdr: 12_000, shopeeUrl: "https://shopee.co.id/gifteryart", isSimulated: true,
  };
  const dataClient = {
    aiDraftLog: { findUnique: async () => ({ usedFallback: false, design: null }) },
    shopeeMapping: { findUnique: async () => currentMapping },
    filamentColor: { findMany: async () => [] },
    design: {
      findUnique: async ({ where, select }: { where: { id?: string; designCode?: string }; select: Prisma.DesignSelect }) => {
        if (!committed || (where.id !== committed.id && where.designCode !== committed.designCode)) return null;
        const assetQuery = typeof select.assets === "object" ? select.assets : undefined;
        const stored = committed.assets?.create;
        const records = Array.isArray(stored) ? stored : [];
        return {
          ...committed, status: "APPROVED_FINAL", approvedAt: new Date("2026-12-12T00:00:00Z"),
          _count: { components: 2 }, shopeeMapping: { variantKey: currentMapping.variantKey },
          assets: records.filter((asset) => asset.assetType === assetQuery?.where?.assetType && asset.mimeType === assetQuery?.where?.mimeType),
        };
      },
      create: async ({ data }: { data: DesignData }) => {
        if (outcome === "ack-error") committed = data;
        throw Error("database write acknowledgement lost");
      },
    },
  };
  return { storage, assets, prisma: dataClient as unknown as PrismaClient, currentMapping };
}

test("removes attempted uploads, including a lost storage acknowledgement", async () => {
  const { prisma, storage, assets } = approvalFixture("storage-error");
  await assert.rejects(approveDesign(prisma, storage, keycap, files), { code: "STORAGE_UNAVAILABLE" });
  assert.equal(assets.size, 0);
});

test("rolls back staged files if the transaction did not commit", async () => {
  const { prisma, storage, assets } = approvalFixture("db-error");
  await assert.rejects(approveDesign(prisma, storage, keycap, files), /database write/);
  assert.equal(assets.size, 0);
});

test("preserves final assets when the database committed before the response was lost", async () => {
  const { prisma, storage, assets, currentMapping } = approvalFixture("ack-error");
  const approved = await approveDesign(prisma, storage, {
    ...keycap, aiDraftLogId: "private-draft", configuration: { privateField: "private-value" },
  }, files);
  assert.equal(assets.size, 2);
  assert.match(approved.designCode, /^GFT-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(approved.summary.switchCount, 1);
  currentMapping.variantKey = "CHANGED";
  currentMapping.priceIdr = 50_000;
  const { spec, previewPath, ...lookup } = await lookupDesign(prisma, approved.designCode.toLowerCase());
  assert.deepEqual(lookup, approved);
  assert.deepEqual(spec, keycap);
  assert.equal(previewPath, `/api/v1/designs/${approved.designCode}/preview`);
  assert.equal(lookup.shopee.variantKey, "KEYCAP_1");
  assert.equal(lookup.shopee.priceIdr, 12_000);
  assert.equal(JSON.stringify(lookup).includes("storageKey"), false);
});

test("serves only the stored preview PNG via the public URL advertised by the design detail", async () => {
  const { prisma, storage, assets } = approvalFixture("ack-error");
  const approved = await approveDesign(prisma, storage, keycap, files);
  const env: AppEnv = {
    NODE_ENV: "test", PORT: 4000, CORS_ORIGIN: "https://frontend.example.com",
    DATABASE_URL: "postgresql://localhost:5432/preview_test", JWT_EXPIRES_IN: "12h",
    STORAGE_DRIVER: "local", LOCAL_STORAGE_DIR: ".storage",
  };
  const server = createApp(env, prisma, storage).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    const details = await fetch(`${base}/api/v1/designs/${approved.designCode}`);
    assert.equal(details.status, 200);
    const { data } = await details.json();
    assert.equal(data.previewPath, `/api/v1/designs/${approved.designCode}/preview`);
    assert.deepEqual(data.spec, keycap);

    const imageUrl = new URL(data.previewPath, base);
    const image = await fetch(imageUrl, { headers: { Origin: env.CORS_ORIGIN } });
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.equal(image.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), preview);

    const previewKey = [...assets.keys()].find((key) => key.endsWith("/preview.png"));
    assert.ok(previewKey && assets.delete(previewKey));
    assert.equal(assets.size, 1);
    const missingPreview = await fetch(imageUrl);
    assert.equal(missingPreview.status, 404);
    assert.equal((await missingPreview.json()).error.code, "DESIGN_PREVIEW_NOT_FOUND");
    const missingDesign = await fetch(`${base}/api/v1/designs/INVALID/preview`);
    assert.equal(missingDesign.status, 404);
    assert.equal((await missingDesign.json()).error.code, "DESIGN_NOT_FOUND");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
