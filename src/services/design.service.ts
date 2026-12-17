import { randomUUID } from "node:crypto";
import type { AppEnv } from "../config/env.js";
import { MAX_ARTWORK_BYTES, MAX_CLICKER_3D_COLORS, MAX_DESIGN_MODEL_BYTES } from "../config/production-rules.js";
import { storageForDriver, StorageSizeError, type Storage } from "../config/storage.js";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { AssetType, ComponentType, DesignStatus, ProductCategory } from "../generated/prisma/enums.js";
import { createDesignCode, designCodePattern } from "../utils/design-code.js";
import { DesignError, invalidDesign } from "../utils/design-error.js";
import { parseDesignSpec, puzzlePreviewSchema, uvPlacement, validateClickerColors, type DesignSpec } from "../validators/design.validator.js";
import { invalidFile, modelAssets, readArtworkFile, type DesignAsset, type DesignFiles } from "./design-assets.js";
import { createClickerPreviewModel } from "./design-preview-model.js";
import { analyzeArtwork, ArtworkAnalysisError, generateUvAssets } from "./image.service.js";

const maxCodeAttempts = 8;
const previewAssets = {
  image: { assetType: AssetType.PREVIEW_PNG, mimeType: "image/png" },
  model: { assetType: AssetType.THREE_MF, mimeType: "model/3mf" },
} satisfies Record<string, Prisma.ProductionAssetWhereInput>;
const publicDesignSelect = {
  designCode: true,
  category: true,
  status: true,
  approvedAt: true,
  title: true,
  priceSnapshotIdr: true,
  shopeeUrlSnapshot: true,
  variantLabelSnapshot: true,
  isSimulatedMapping: true,
  specSnapshotJson: true,
  filamentSummaryJson: true,
  shopeeMapping: { select: { variantKey: true } },
  _count: { select: { components: true } },
} satisfies Prisma.DesignSelect;
type PublicDesignRow = Prisma.DesignGetPayload<{ select: typeof publicDesignSelect }>;

function publicDesign(row: PublicDesignRow) {
  const { designCode, category, status, approvedAt } = row;
  const snapshot = row.specSnapshotJson;
  const spec = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : {};
  const variantKey = typeof spec.variantKey === "string" ? spec.variantKey : row.shopeeMapping.variantKey;
  return {
    designCode, category, status, approvedAt,
    shopee: {
      variantKey,
      variantLabel: row.variantLabelSnapshot,
      priceIdr: row.priceSnapshotIdr,
      url: row.shopeeUrlSnapshot,
      isSimulated: row.isSimulatedMapping,
      checkoutInstruction: `Salin kode desain ${designCode} dan tempelkan pada kolom Catatan Pesanan di Shopee.`,
    },
    summary: {
      title: row.title,
      componentCount: row._count.components,
      switchCount: typeof spec.switchCount === "number" ? spec.switchCount : 0,
      filamentCount: Array.isArray(row.filamentSummaryJson) ? row.filamentSummaryJson.length : 0,
    },
  };
}

function storageUnavailable() {
  return new DesignError(503, "STORAGE_UNAVAILABLE", "Penyimpanan desain belum dapat diakses. Coba lagi.");
}

async function resolveArtwork(storage: Storage, spec: DesignSpec, artworkFile?: DesignFiles["artworkFile"]) {
  if (spec.category === ProductCategory.PUZZLE_KEYCAP) {
    if (artworkFile) throw invalidDesign("artworkFile", "Puzzle Keycap menggunakan konfigurasi huruf.");
    return undefined;
  }
  if (artworkFile) {
    if (spec.uploadToken) throw invalidDesign("uploadToken", "Kirim artworkFile atau uploadToken.");
    return readArtworkFile(artworkFile.buffer, artworkFile.mimetype);
  }
  if (!spec.uploadToken) {
    if ("uvRegistration" in spec) throw invalidDesign("artworkFile", "Unggah artwork untuk desain UV.");
    return undefined;
  }

  const buffer = await storage.read(`uploads/artwork/${spec.uploadToken}`, MAX_ARTWORK_BYTES).catch((error: unknown) => {
    if (error instanceof StorageSizeError) throw invalidFile("artworkFile", "Ukuran artwork maksimal 5 MiB.");
    throw storageUnavailable();
  });
  if (!buffer) throw invalidDesign("uploadToken", "Upload token tidak ditemukan. Unggah ulang artwork.");
  return readArtworkFile(buffer);
}

function getVariantKey(spec: DesignSpec) {
  switch (spec.category) {
    case ProductCategory.PUZZLE_KEYCAP: return `KEYCAP_${spec.letters.length}`;
    case ProductCategory.CLICKER_3D: return `CLICKER_3D_${spec.switchCount}SLOT`;
    default: return `${spec.category}_STD`;
  }
}

async function prepareDesign(prisma: PrismaClient, storage: Storage, input: unknown, artworkFile?: DesignFiles["artworkFile"]) {
  const spec = parseDesignSpec(input);
  const artwork = await resolveArtwork(storage, spec, artworkFile);
  const removeWhiteBg = "removeWhiteBg" in spec ? spec.removeWhiteBg : undefined;
  const analysis = artwork
    ? await analyzeArtwork(artwork.buffer, removeWhiteBg ?? (spec.category === ProductCategory.CLICKER_3D)).catch((error: unknown) => {
      if (!(error instanceof ArtworkAnalysisError)) throw error;
      if (error.code === "INVALID_FILE") throw invalidFile("artworkFile", error.message);
      throw invalidDesign("artworkFile", error.message);
    })
    : undefined;

  const variantKey = getVariantKey(spec);
  let artworkColors: string[] = [];
  let colors = [spec.baseColorHex];
  if (spec.category === ProductCategory.PUZZLE_KEYCAP) {
    colors = [...new Set([spec.baseColorHex, ...spec.letters.flatMap((letter) => [letter.bodyColorHex, letter.textColorHex])])];
    if (spec.aiDraftLogId) {
      const draft = await prisma.aiDraftLog.findUnique({
        where: { id: spec.aiDraftLogId },
        select: { usedFallback: true, design: { select: { id: true } } },
      });
      if (!draft || draft.usedFallback || draft.design) {
        throw invalidDesign("aiDraftLogId", "Draf AI tidak tersedia untuk persetujuan.");
      }
    }
  } else if (spec.category === ProductCategory.CLICKER_3D) {
    ({ artworkColors, filamentColors: colors } = validateClickerColors(spec, analysis?.dominantColors));
  } else if (analysis && artwork) {
    uvPlacement(spec.uvRegistration, analysis, artwork.mimeType === "image/svg+xml");
  }

  const [mapping, catalog] = await Promise.all([
    prisma.shopeeMapping.findUnique({
      where: { variantKey, category: spec.category, isActive: true },
      select: { id: true, variantKey: true, variantLabel: true, priceIdr: true, shopeeUrl: true, isSimulated: true },
    }),
    prisma.filamentColor.findMany({
      where: { isActive: true }, select: { hex: true, name: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    }),
  ]);
  if (!mapping) throw invalidDesign("category", "Varian Shopee aktif untuk konfigurasi ini belum tersedia.");

  const filamentSummary = colors.map((hex, index) => ({
    extruderSlot: index < MAX_CLICKER_3D_COLORS ? index + 1 : null,
    hex,
    name: catalog.find((color) => color.hex.toUpperCase() === hex)?.name ?? hex,
  }));
  const { id, ...matchedVariant } = mapping;
  return { spec, artwork, analysis, artworkColors, filamentSummary, matchedVariant, shopeeMappingId: id };
}

export async function validateDesign(prisma: PrismaClient, storage: Storage, input: unknown) {
  const design = await prepareDesign(prisma, storage, input);
  return {
    valid: true,
    resolvedCategory: design.spec.category,
    matchedVariant: design.matchedVariant,
    filamentSummary: design.filamentSummary,
  };
}

type PreparedDesign = Awaited<ReturnType<typeof prepareDesign>>;

function designComponents({ spec, artworkColors, analysis, filamentSummary }: PreparedDesign) {
  const slot = (hex: string) => filamentSummary.find((color) => color.hex === hex)?.extruderSlot ?? null;
  const base = {
    componentType: ComponentType.BASE,
    baseColorHex: spec.baseColorHex,
    extruderSlot: slot(spec.baseColorHex),
  };
  if (spec.category === ProductCategory.PUZZLE_KEYCAP) {
    return [
      ...spec.letters.map((letter, index) => ({
        sequenceOrder: index + 1,
        componentType: ComponentType.KEYCAP,
        character: letter.character,
        fontName: letter.fontName ?? spec.fontName,
        bodyColorHex: letter.bodyColorHex,
        textColorHex: letter.textColorHex,
        extruderSlot: slot(letter.bodyColorHex),
        metadataJson: { casingStyle: letter.casingStyle, textExtruderSlot: slot(letter.textColorHex) },
      })),
      { ...base, sequenceOrder: spec.letters.length + 1, metadataJson: { size: spec.size } },
    ];
  }
  const baseDetails = {
    shape: spec.baseShape,
    hangTab: spec.hangTab,
    ...(spec.hangTab ? { holeDiameterMm: spec.holeDiameterMm } : {}),
  };
  const components: Prisma.DesignComponentCreateWithoutDesignInput[] = [
    { ...base, sequenceOrder: 1, metadataJson: baseDetails },
  ];
  if (spec.category === ProductCategory.CLICKER_3D) {
    for (const color of artworkColors) {
      components.push({
        sequenceOrder: components.length + 1, componentType: ComponentType.CLICKER_TOP,
        bodyColorHex: color, extruderSlot: slot(color),
      });
    }
  } else {
    components.push({
      sequenceOrder: 2, componentType: ComponentType.UV_LAYER,
      metadataJson: { colorCount: analysis?.detectedColorCount ?? 0, dpi: spec.uvRegistration.dpi },
    });
  }
  if (spec.hangTab) {
    components.push({
      sequenceOrder: components.length + 1, componentType: ComponentType.HANG_TAB,
      baseColorHex: spec.baseColorHex, extruderSlot: slot(spec.baseColorHex),
      metadataJson: { holeDiameterMm: spec.holeDiameterMm },
    });
  }
  return components;
}

function designSummary(spec: DesignSpec) {
  switch (spec.category) {
    case ProductCategory.PUZZLE_KEYCAP: return { title: spec.title ?? spec.text, switchCount: spec.letters.length };
    case ProductCategory.CLICKER_3D: return { title: spec.title ?? spec.text ?? "Fidget Clicker 3D", switchCount: spec.switchCount };
    case ProductCategory.CLICKER_2D_UV: return { title: spec.title ?? "Fidget Clicker 2D UV", switchCount: 1 };
    case ProductCategory.KEYCHAIN_UV: return { title: spec.title ?? "Gantungan Kunci UV", switchCount: 0 };
  }
}

async function designAssets(design: PreparedDesign, files: DesignFiles) {
  const assets = await modelAssets(files);
  const { artwork, spec, analysis } = design;
  if (artwork && analysis) {
    assets.push({ ...artwork, widthPx: analysis.widthPx, heightPx: analysis.heightPx, assetType: AssetType.RAW_UPLOAD });
    if ("uvRegistration" in spec) {
      const { image, overlay } = await generateUvAssets(artwork.buffer, artwork.mimeType, spec, analysis);
      assets.push(
        { ...image, assetType: AssetType.UV_IMAGE, fileName: "uv.png", mimeType: "image/png" },
        { ...overlay, assetType: AssetType.ALIGNMENT_OVERLAY, fileName: "alignment-overlay.png", mimeType: "image/png" },
      );
    }
  }
  return assets;
}

async function removeFailedAssets(storage: Storage, keys: string[]) {
  const removed = await Promise.allSettled(keys.map((key) => storage.remove(key)));
  if (removed.some((result) => result.status === "rejected")) {
    console.error("Pembersihan aset persetujuan gagal.", keys);
  }
}

async function storeDesignAssets(storage: Storage, assets: DesignAsset[], prefix: string) {
  const keys: string[] = [];
  const records: Prisma.ProductionAssetCreateWithoutDesignInput[] = [];
  try {
    for (const { buffer, ...metadata } of assets) {
      const storageKey = `${prefix}/${metadata.fileName}`;
      keys.push(storageKey);
      await storage.upload(storageKey, buffer, metadata.mimeType);
      records.push({ ...metadata, sizeBytes: buffer.length, storageDriver: storage.driver, storageKey });
    }
  } catch {
    await removeFailedAssets(storage, keys);
    throw storageUnavailable();
  }
  return { keys, records };
}

export async function approveDesign(prisma: PrismaClient, storage: Storage, input: unknown, files: DesignFiles) {
  const prepared = await prepareDesign(prisma, storage, input, files.artworkFile);
  const { spec, matchedVariant, shopeeMappingId, filamentSummary } = prepared;
  const { title, switchCount } = designSummary(spec);
  const assets = await designAssets(prepared, files);
  const components = designComponents(prepared);

  for (let attempt = 0; attempt < maxCodeAttempts; attempt++) {
    const designCode = createDesignCode();
    if (await prisma.design.findUnique({ where: { designCode }, select: { id: true } })) continue;

    // The attempt ID prevents a code collision from overwriting another request's files.
    const id = randomUUID();
    const { keys, records } = await storeDesignAssets(storage, assets, `designs/${designCode}/${id}`);
    try {
      const row = await prisma.design.create({
        data: {
          id,
          designCode,
          category: spec.category,
          title,
          specSnapshotJson: { ...spec, variantKey: matchedVariant.variantKey, switchCount },
          uvRegistrationJson: "uvRegistration" in spec ? spec.uvRegistration : undefined,
          filamentSummaryJson: filamentSummary,
          shopeeMappingId,
          priceSnapshotIdr: matchedVariant.priceIdr,
          shopeeUrlSnapshot: matchedVariant.shopeeUrl,
          variantLabelSnapshot: matchedVariant.variantLabel,
          isSimulatedMapping: matchedVariant.isSimulated,
          aiDraftLogId: "aiDraftLogId" in spec ? spec.aiDraftLogId : undefined,
          components: { create: components },
          assets: { create: records },
        },
        select: publicDesignSelect,
      });
      return publicDesign(row);
    } catch (error) {
      // A dropped DB connection can hide a successful commit. Check the attempt ID
      // before removing objects. If the DB is unavailable, leave them intact.
      const committed = await prisma.design.findUnique({ where: { id }, select: publicDesignSelect });
      if (committed) return publicDesign(committed);
      await removeFailedAssets(storage, keys);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        if (await prisma.design.findUnique({ where: { designCode }, select: { id: true } })) continue;
        if ("aiDraftLogId" in spec && spec.aiDraftLogId) {
          throw invalidDesign("aiDraftLogId", "Draf AI sudah digunakan.");
        }
      }
      throw error;
    }
  }
  throw new DesignError(503, "DESIGN_CODE_UNAVAILABLE", "Kode desain belum dapat dibuat. Coba lagi.");
}

function designNotFound() {
  return new DesignError(404, "DESIGN_NOT_FOUND", "Kode desain tidak ditemukan.");
}

function lookupCode(input: string) {
  const designCode = input.toUpperCase();
  if (!designCodePattern.test(designCode)) throw designNotFound();
  return designCode;
}

export async function lookupDesign(prisma: PrismaClient, input: string) {
  const designCode = lookupCode(input);
  const row = await prisma.design.findUnique({
    where: { designCode },
    select: {
      ...publicDesignSelect,
      assets: { where: { OR: Object.values(previewAssets) }, select: { assetType: true } },
    },
  });
  if (!row) throw designNotFound();
  const preview = row.category === ProductCategory.PUZZLE_KEYCAP
    ? puzzlePreviewSchema.safeParse(row.specSnapshotJson)
    : undefined;
  const hasAsset = (type: AssetType) => row.assets.some(asset => asset.assetType === type);
  return {
    ...publicDesign(row),
    spec: preview?.success ? preview.data : null,
    previewPath: hasAsset(AssetType.PREVIEW_PNG) ? `/api/v1/designs/${row.designCode}/preview` : null,
    modelPreviewPath: row.category === ProductCategory.CLICKER_3D && hasAsset(AssetType.THREE_MF)
      ? `/api/v1/designs/${row.designCode}/preview-model`
      : null,
  };
}

function previewNotFound() {
  return new DesignError(404, "DESIGN_PREVIEW_NOT_FOUND", "Pratinjau desain tidak tersedia.");
}

export async function readDesignPreview(
  prisma: PrismaClient, env: AppEnv, storage: Storage, input: string, format: keyof typeof previewAssets = "image",
) {
  const designCode = lookupCode(input);
  const design = await prisma.design.findUnique({
    where: { designCode, status: DesignStatus.APPROVED_FINAL },
    select: {
      category: true,
      assets: {
        where: previewAssets[format],
        select: { storageDriver: true, storageKey: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!design) throw designNotFound();
  if (format === "model" && design.category !== ProductCategory.CLICKER_3D) throw previewNotFound();

  const asset = design.assets[0];
  if (!asset) throw previewNotFound();
  const assetStorage = storageForDriver(env, storage, asset.storageDriver);
  if (!assetStorage) throw storageUnavailable();

  const maxBytes = format === "model" ? MAX_DESIGN_MODEL_BYTES : MAX_ARTWORK_BYTES;
  const bytes = await assetStorage.read(asset.storageKey, maxBytes).catch(() => {
    throw storageUnavailable();
  });
  if (!bytes) throw previewNotFound();
  if (format === "image") return bytes;
  try {
    return createClickerPreviewModel(bytes);
  } catch {
    throw previewNotFound();
  }
}
