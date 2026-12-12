import {
  BASE_SHAPES, HANG_TAB_DIAMETER_MM, KEYCAP_CASING_STYLES, KEYCAP_FONTS, KEYCAP_MAX_LENGTH, KEYCAP_SIZES,
  MAX_ARTWORK_BYTES, MAX_CLICKER_3D_COLORS, MIN_UV_DPI,
} from "../config/production-rules.js";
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
      maxLength: KEYCAP_MAX_LENGTH,
      supportedFonts: KEYCAP_FONTS,
      casingStyles: KEYCAP_CASING_STYLES,
      sizes: KEYCAP_SIZES,
    },
    clickerRules: {
      maxFilamentColors3D: MAX_CLICKER_3D_COLORS,
      baseShapes: BASE_SHAPES,
      hangTabDiameterMm: HANG_TAB_DIAMETER_MM,
      maxUploadBytes: MAX_ARTWORK_BYTES,
    },
    uvRules: { minDpi: MIN_UV_DPI, maxUploadBytes: MAX_ARTWORK_BYTES },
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
