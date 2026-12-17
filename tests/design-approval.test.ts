import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { strToU8, strFromU8, unzipSync, zipSync } from "fflate";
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
        const filter = assetQuery?.where;
        const filters = filter?.OR ?? (filter ? [filter] : []);
        const stored = committed.assets?.create;
        const records = Array.isArray(stored) ? stored : [];
        return {
          ...committed, status: "APPROVED_FINAL", approvedAt: new Date("2026-12-12T00:00:00Z"),
          _count: { components: 2 }, shopeeMapping: { variantKey: currentMapping.variantKey },
          assets: records.filter(asset => filters.some(condition =>
            asset.assetType === condition.assetType && asset.mimeType === condition.mimeType)),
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
  const { spec, previewPath, modelPreviewPath, ...lookup } = await lookupDesign(prisma, approved.designCode.toLowerCase());
  assert.deepEqual(lookup, approved);
  assert.deepEqual(spec, keycap);
  assert.equal(previewPath, `/api/v1/designs/${approved.designCode}/preview`);
  assert.equal(modelPreviewPath, null);
  assert.equal(lookup.shopee.variantKey, "KEYCAP_1");
  assert.equal(lookup.shopee.priceIdr, 12_000);
  assert.equal(JSON.stringify(lookup).includes("storageKey"), false);
});

async function withDesignApi(prisma: PrismaClient, storage: Storage, run: (base: string, origin: string) => Promise<void>) {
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
    await run(`http://127.0.0.1:${address.port}`, env.CORS_ORIGIN);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("serves only the stored preview PNG via the public URL advertised by the design detail", async () => {
  const { prisma, storage, assets } = approvalFixture("ack-error");
  const approved = await approveDesign(prisma, storage, keycap, files);
  await withDesignApi(prisma, storage, async (base, origin) => {
    const details = await fetch(`${base}/api/v1/designs/${approved.designCode}`);
    assert.equal(details.status, 200);
    const { data } = await details.json();
    assert.equal(data.previewPath, `/api/v1/designs/${approved.designCode}/preview`);
    assert.deepEqual(data.spec, keycap);

    const imageUrl = new URL(data.previewPath, base);
    const image = await fetch(imageUrl, { headers: { Origin: origin } });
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
    const unsupported = await fetch(`${base}/api/v1/designs/${approved.designCode}/preview-model`);
    assert.equal(unsupported.status, 404);
    assert.equal((await unsupported.json()).error.code, "DESIGN_PREVIEW_NOT_FOUND");
  });
});

test("serves a Clicker preview 3MF with the stored geometry and colors without production metadata", async () => {
  const entries = unzipSync(model);
  const path = "3D/3dmodel.model";
  entries[path] = strToU8(`<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" unit="millimeter">
    <metadata name="private">production note</metadata><resources>
    <basematerials id="1"><base name="Filament" displaycolor="#FF88AAFF"/></basematerials>
    <object id="2" type="model" pid="1" pindex="0"><mesh><vertices>
    <vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/>
    </vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>
    <object id="3" type="model"><components><component objectid="2"/></components></object>
    </resources><build><item objectid="3" transform="1 0 0 0 1 0 0 0 1 25 30 0"/></build></model>`);
  entries["Metadata/settings.config"] = strToU8("private slicer settings");
  const productionModel = Buffer.from(zipSync(entries));
  const { prisma, storage, assets } = approvalFixture("ack-error");
  const approved = await approveDesign(prisma, storage, {
    category: "CLICKER_3D", text: "TES", baseShape: "Disk", baseColorHex: "#FFFFFF", artworkColors: ["#FF88AA"],
  }, { ...files, model3mf: { buffer: productionModel, mimetype: "model/3mf" } });

  await withDesignApi(prisma, storage, async (base, origin) => {
    const details = await fetch(`${base}/api/v1/designs/${approved.designCode}`);
    assert.equal(details.status, 200);
    const { data } = await details.json();
    assert.equal(data.modelPreviewPath, `/api/v1/designs/${approved.designCode}/preview-model`);
    assert.equal(data.previewPath, `/api/v1/designs/${approved.designCode}/preview`);

    const url = new URL(data.modelPreviewPath, base);
    const response = await fetch(url, { headers: { Origin: origin } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "model/3mf");
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    const result = unzipSync(new Uint8Array(await response.arrayBuffer()));
    assert.deepEqual(Object.keys(result).sort(), [path, "[Content_Types].xml", "_rels/.rels"].sort());
    const xml = strFromU8(result[path]);
    assert.match(xml, /displaycolor="#FF88AAFF"/);
    assert.match(xml, /<triangle v1="0" v2="1" v3="2"\/>/);
    assert.match(xml, /<component objectid="2"\/>/);
    assert.match(xml, /<item objectid="3" transform="1 0 0 0 1 0 0 0 1 25 30 0"\/>/);
    assert.doesNotMatch(xml, /metadata|production note/);

    const modelKey = [...assets.keys()].find(key => key.endsWith("/model.3mf"));
    assert.ok(modelKey);
    assert.deepEqual(assets.get(modelKey), productionModel);
    assets.set(modelKey, Buffer.from("invalid ZIP"));
    const unavailable = await fetch(url);
    assert.equal(unavailable.status, 404);
    assert.equal((await unavailable.json()).error.code, "DESIGN_PREVIEW_NOT_FOUND");
  });
});
