import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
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
      findUnique: async ({ where }: { where: { id?: string; designCode?: string } }) => {
        if (!committed || (where.id !== committed.id && where.designCode !== committed.designCode)) return null;
        return {
          ...committed, status: "APPROVED_FINAL", approvedAt: new Date("2026-12-12T00:00:00Z"),
          _count: { components: 2 }, shopeeMapping: { variantKey: currentMapping.variantKey },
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
  const { spec, ...lookup } = await lookupDesign(prisma, approved.designCode.toLowerCase());
  assert.deepEqual(lookup, approved);
  assert.deepEqual(spec, keycap);
  assert.equal(lookup.shopee.variantKey, "KEYCAP_1");
  assert.equal(lookup.shopee.priceIdr, 12_000);
  assert.equal(JSON.stringify(lookup).includes("storageKey"), false);
});
