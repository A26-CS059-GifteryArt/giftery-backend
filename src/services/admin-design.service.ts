import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { DesignStatus } from "../generated/prisma/enums.js";
import { ApiError } from "../utils/api-error.js";
import { designCodePattern } from "../utils/design-code.js";
import type { AdminDesignFilters } from "../validators/admin.validator.js";

const summarySelect = {
  id: true, designCode: true, category: true, status: true, reviewStatus: true, title: true, approvedAt: true,
} satisfies Prisma.DesignSelect;

const detailSelect = {
  ...summarySelect,
  priceSnapshotIdr: true,
  shopeeUrlSnapshot: true,
  variantLabelSnapshot: true,
  isSimulatedMapping: true,
  filamentSummaryJson: true,
  uvRegistrationJson: true,
  components: {
    orderBy: { sequenceOrder: "asc" },
    select: {
      sequenceOrder: true, componentType: true, character: true, fontName: true, textColorHex: true,
      bodyColorHex: true, baseColorHex: true, extruderSlot: true, metadataJson: true,
    },
  },
  assets: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, assetType: true, fileName: true, sizeBytes: true, widthPx: true, heightPx: true, dpi: true },
  },
  reviewLogs: {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true, fromStatus: true, toStatus: true, digitalCheckPassed: true,
      physicalTestStatus: true, notes: true, createdAt: true,
      adminUser: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.DesignSelect;

type SummaryRow = Prisma.DesignGetPayload<{ select: typeof summarySelect }>;
type DetailRow = Prisma.DesignGetPayload<{ select: typeof detailSelect }>;

export function adminDesignCode(input: string) {
  const code = input.trim().toUpperCase();
  if (!designCodePattern.test(code)) throw designNotFound();
  return code;
}

export function designNotFound() {
  return new ApiError(404, "DESIGN_NOT_FOUND", "Kode desain tidak ditemukan.");
}

function designSummary(row: SummaryRow) {
  const { id, designCode, category, status, reviewStatus, approvedAt, title } = row;
  return { id, designCode, category, status, reviewStatus, approvedAt, title: title ?? designCode };
}

function objectMetadata(value: Prisma.JsonValue) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function designDetail(row: DetailRow) {
  return {
    ...designSummary(row),
    shopee: {
      variantLabel: row.variantLabelSnapshot, priceIdr: row.priceSnapshotIdr,
      url: row.shopeeUrlSnapshot, isSimulated: row.isSimulatedMapping,
    },
    filamentSummary: Array.isArray(row.filamentSummaryJson) ? row.filamentSummaryJson : [],
    uvRegistration: row.uvRegistrationJson,
    components: row.components.map(({ metadataJson, ...component }) => {
      const { character, fontName, textColorHex, bodyColorHex } = component;
      const metadata = {
        ...objectMetadata(metadataJson),
        ...(character ? { character } : {}),
        ...(fontName ? { fontName } : {}),
        ...(textColorHex ? { textColorHex } : {}),
        ...(bodyColorHex ? { bodyColorHex } : {}),
      };
      return { ...component, metadata: Object.keys(metadata).length ? metadata : null };
    }),
    assets: row.assets.map(({ widthPx, heightPx, dpi, ...asset }) => ({
      ...asset,
      widthPx: widthPx ?? undefined,
      heightPx: heightPx ?? undefined,
      dpi: dpi ?? undefined,
      downloadPath: `/api/v1/admin/designs/${row.designCode}/assets/${encodeURIComponent(asset.id)}/download`,
    })),
    reviewLogs: row.reviewLogs,
  };
}

export async function listAdminDesigns(prisma: PrismaClient, filters: AdminDesignFilters) {
  const { search, category, reviewStatus, page, limit } = filters;
  const contains = search?.replace(/[\\%_]/g, "\\$&");
  const where = {
    status: DesignStatus.APPROVED_FINAL, category, reviewStatus,
    OR: contains ? [
      { designCode: { contains, mode: "insensitive" } },
      { title: { contains, mode: "insensitive" } },
    ] : undefined,
  } satisfies Prisma.DesignWhereInput;
  const [rows, total] = await prisma.$transaction([
    prisma.design.findMany({
      where, select: summarySelect, orderBy: [{ approvedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit, take: limit,
    }),
    prisma.design.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { items: rows.map(designSummary), total, page, limit };
}

export async function getAdminDesign(prisma: PrismaClient, input: string) {
  const detail = await prisma.design.findUnique({
    where: { designCode: adminDesignCode(input), status: DesignStatus.APPROVED_FINAL },
    select: detailSelect,
  });
  if (!detail) throw designNotFound();
  return designDetail(detail);
}
