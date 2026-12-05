import type { PrismaClient } from "../generated/prisma/client.js";
import type { ProductCategory } from "../generated/prisma/enums.js";

const maxUploadBytes = 5 * 1024 * 1024;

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
      maxFilamentColors3D: 4,
      baseShapes: ["Outline", "Disk", "Round sq.", "Six-side", "Heart", "Pill"],
      hangTabDiameterMm: { min: 3, max: 8, default: 4 },
      maxUploadBytes,
    },
    uvRules: { minDpi: 300, maxUploadBytes },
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
