import { MAX_ARTWORK_BYTES, MAX_CLICKER_3D_COLORS } from "../config/production-rules.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import type { ProductCategory } from "../generated/prisma/enums.js";

export async function getCatalogOptions(prisma: PrismaClient) {
  const filamentColors = await prisma.filamentColor.findMany({
    where: { isActive: true },
    select: { code: true, name: true, hex: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });

  return {
    filamentColors,
    keycapRules: {
      maxLength: 8,
      supportedFonts: ["Sans", "Serif", "Mono", "Rounded"],
      casingStyles: ["Smooth", "Bubbly"],
      sizes: ["Kecil", "Sedang", "Besar"],
    },
    clickerRules: {
      maxFilamentColors3D: MAX_CLICKER_3D_COLORS,
      baseShapes: ["Outline", "Disk", "Round sq.", "Six-side", "Heart", "Pill"],
      hangTabDiameterMm: { min: 3, max: 8, default: 4 },
      maxUploadBytes: MAX_ARTWORK_BYTES,
    },
    uvRules: { minDpi: 300, maxUploadBytes: MAX_ARTWORK_BYTES },
  };
}

export function listShopeeMappings(prisma: PrismaClient, category?: ProductCategory) {
  return prisma.shopeeMapping.findMany({
    where: { isActive: true, category },
    select: {
      id: true,
      category: true,
      variantKey: true,
      variantLabel: true,
      priceIdr: true,
      shopeeUrl: true,
      isSimulated: true,
    },
    orderBy: [{ category: "asc" }, { priceIdr: "asc" }, { variantKey: "asc" }],
  });
}
