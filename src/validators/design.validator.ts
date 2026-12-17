import { z } from "zod";
import {
  BASE_SHAPES, HANG_TAB_DIAMETER_MM, KEYCAP_CASING_STYLES, KEYCAP_FONTS, KEYCAP_MAX_LENGTH, KEYCAP_SIZES,
  MAX_BASE_SIDE_MM, MAX_CLICKER_3D_COLORS, MAX_IMAGE_PIXELS, MIN_UV_DPI,
} from "../config/production-rules.js";
import { ProductCategory } from "../generated/prisma/enums.js";
import { DesignError, invalidDesign } from "../utils/design-error.js";

const hex = z.string().regex(/^#[a-f\d]{6}$/i, "Gunakan warna hex #RRGGBB.").transform((value) => value.toUpperCase());
const dimension = z.number().positive().max(MAX_BASE_SIDE_MM);
export const artworkTokenSchema = z.string().regex(/^tmp_art_[0-9a-f]{32}$/);
const uvRegistration = z.object({
  baseWidthMm: dimension,
  baseHeightMm: dimension,
  printAreaWidthMm: dimension,
  printAreaHeightMm: dimension,
  offsetXMm: z.number().min(-MAX_BASE_SIDE_MM).max(MAX_BASE_SIDE_MM),
  offsetYMm: z.number().min(-MAX_BASE_SIDE_MM).max(MAX_BASE_SIDE_MM),
  scale: z.number().min(0.1).max(2),
  rotationDeg: z.number().min(0).max(360),
  dpi: z.number().int().min(MIN_UV_DPI),
});

const common = {
  baseColorHex: hex,
  title: z.string().trim().min(1).max(120).optional(),
  configuration: z.record(z.string(), z.json()).optional(),
};
const artworkFields = {
  uploadToken: artworkTokenSchema.optional(),
  removeWhiteBg: z.boolean().optional(),
};
const base = {
  ...common,
  ...artworkFields,
  baseShape: z.enum(BASE_SHAPES),
  hangTab: z.boolean().default(false),
  holeDiameterMm: z.number().optional(),
};
const point = z.tuple([z.number(), z.number()]);
const uvBase = {
  ...base,
  uvRegistration,
  baseOutlineMm: z.array(point).min(3).max(1024).optional(),
};
const puzzleDesignSchema = z.object({
  ...common,
  category: z.literal(ProductCategory.PUZZLE_KEYCAP),
  text: z.string().regex(/^[A-Z0-9]+$/, "Gunakan huruf A–Z atau angka 0–9.").max(KEYCAP_MAX_LENGTH),
  fontName: z.enum(KEYCAP_FONTS),
  size: z.enum(KEYCAP_SIZES),
  letters: z.array(z.object({
    character: z.string().regex(/^[A-Z0-9]$/),
    fontName: z.enum(KEYCAP_FONTS).optional(),
    textColorHex: hex,
    bodyColorHex: hex,
    casingStyle: z.enum(KEYCAP_CASING_STYLES),
  })).min(1).max(KEYCAP_MAX_LENGTH),
  aiDraftLogId: z.string().trim().min(1).max(128).optional(),
});

export const puzzlePreviewSchema = puzzleDesignSchema.pick({
  category: true, text: true, fontName: true, size: true, baseColorHex: true, letters: true,
});

const designSchema = z.discriminatedUnion("category", [
  puzzleDesignSchema,
  z.object({
    ...base,
    category: z.literal(ProductCategory.CLICKER_3D),
    text: z.string().trim().min(1).max(120).optional(),
    artworkColors: z.array(hex).min(1).max(64).optional(),
    switchCount: z.number().int().positive().max(64).default(1),
  }),
  z.object({ ...uvBase, category: z.literal(ProductCategory.CLICKER_2D_UV) }),
  z.object({ ...uvBase, category: z.literal(ProductCategory.KEYCHAIN_UV) }),
]);

export type DesignSpec = z.output<typeof designSchema>;
export type UvDesignSpec = Extract<DesignSpec, { uvRegistration: unknown }>;
export type UvRegistration = UvDesignSpec["uvRegistration"];

export function parseDesignSpec(input: unknown): DesignSpec {
  const result = designSchema.safeParse(input);
  if (!result.success) {
    throw new DesignError(422, "VALIDATION_ERROR", "Spesifikasi desain tidak valid.", result.error.issues.map((issue) => ({
      field: issue.path.join(".") || "spec",
      message: issue.message,
    })));
  }

  const spec = result.data;
  if (spec.category === ProductCategory.PUZZLE_KEYCAP) {
    if (spec.letters.length !== spec.text.length) {
      throw invalidDesign("letters", "Jumlah konfigurasi huruf harus sama dengan panjang teks.");
    }
    const mismatch = spec.letters.findIndex(({ character }, index) => character !== spec.text[index]);
    if (mismatch !== -1) {
      throw invalidDesign(`letters.${mismatch}.character`, "Karakter harus cocok dengan teks desain.");
    }
    return spec;
  }

  if (spec.hangTab) {
    const diameter = spec.holeDiameterMm ?? HANG_TAB_DIAMETER_MM.default;
    if (diameter < HANG_TAB_DIAMETER_MM.min || diameter > HANG_TAB_DIAMETER_MM.max) {
      throw invalidDesign("holeDiameterMm", "Diameter lubang hang tab harus 3–8 mm.");
    }
    spec.holeDiameterMm = diameter;
  }
  if ("uvRegistration" in spec) validateUvBase(spec);
  return spec;
}

function validateUvBase(spec: UvDesignSpec) {
  const uv = spec.uvRegistration;
  if (uv.printAreaWidthMm > uv.baseWidthMm || uv.printAreaHeightMm > uv.baseHeightMm) {
    throw invalidDesign("uvRegistration", "Area aman cetak harus berada di dalam dimensi base.");
  }

  const canvasWidth = mmToPixels(uv.baseWidthMm, uv.dpi);
  const canvasHeight = mmToPixels(uv.baseHeightMm, uv.dpi);
  if (canvasWidth * canvasHeight > MAX_IMAGE_PIXELS
      || mmToPixels(uv.printAreaWidthMm, uv.dpi) < 1 || mmToPixels(uv.printAreaHeightMm, uv.dpi) < 1) {
    throw invalidDesign("uvRegistration", "Dimensi dan DPI menghasilkan ukuran kanvas UV yang tidak didukung.");
  }

  const outline = spec.baseOutlineMm;
  if (spec.baseShape === "Outline" && !outline) {
    throw invalidDesign("baseOutlineMm", "Base Outline memerlukan koordinat kontur dari model 3D.");
  }
  if (outline?.some(([x, y]) => Math.abs(x) > uv.baseWidthMm / 2 || Math.abs(y) > uv.baseHeightMm / 2)) {
    throw invalidDesign("baseOutlineMm", "Kontur tidak boleh berada di luar dimensi base.");
  }
  if (outline) {
    const doubledArea = outline.reduce((area, [x, y], index) => {
      const [nextX, nextY] = outline[(index + 1) % outline.length];
      return area + x * nextY - nextX * y;
    }, 0);
    if (Math.abs(doubledArea) < 1e-6) {
      throw invalidDesign("baseOutlineMm", "Kontur base harus memiliki luas.");
    }
  }
}

export function mmToPixels(value: number, dpi: number) {
  return Math.round(value * (dpi / 25.4));
}

export function uvPlacement(uv: UvRegistration, dimensions: { widthPx: number; heightPx: number }, vector: boolean) {
  const factor = Math.min(uv.printAreaWidthMm / dimensions.widthPx, uv.printAreaHeightMm / dimensions.heightPx) * uv.scale;
  const widthMm = dimensions.widthPx * factor;
  const heightMm = dimensions.heightPx * factor;
  const angle = (uv.rotationDeg % 360) * Math.PI / 180;
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const halfWidth = (widthMm * cos + heightMm * sin) / 2;
  const halfHeight = (heightMm * cos + widthMm * sin) / 2;
  if (Math.abs(uv.offsetXMm) + halfWidth > uv.printAreaWidthMm / 2 + 1e-8
      || Math.abs(uv.offsetYMm) + halfHeight > uv.printAreaHeightMm / 2 + 1e-8) {
    throw invalidDesign("uvRegistration", "Artwork yang sudah diposisikan dan diputar keluar dari area aman cetak.");
  }

  const widthPx = Math.max(1, mmToPixels(widthMm, uv.dpi));
  const heightPx = Math.max(1, mmToPixels(heightMm, uv.dpi));
  if (!vector && (dimensions.widthPx < widthPx || dimensions.heightPx < heightPx)) {
    throw invalidDesign("artworkFile", `Resolusi artwork tidak cukup untuk dicetak pada ${uv.dpi} DPI.`);
  }
  return { widthMm, heightMm, widthPx, heightPx };
}

export function validateClickerColors(
  spec: Extract<DesignSpec, { category: "CLICKER_3D" }>,
  detected?: readonly string[],
) {
  if (!detected && (!spec.text || !spec.artworkColors)) {
    throw invalidDesign("artworkColors", "Sertakan file artwork, uploadToken, atau teks dengan daftar warna artwork.");
  }
  const artworkColors = [...new Set(spec.artworkColors ?? detected)];
  const filamentColors = [...new Set([spec.baseColorHex, ...artworkColors])];
  const detectedColorCount = Math.max(detected?.length ?? 0, filamentColors.length);
  if (detectedColorCount > MAX_CLICKER_3D_COLORS) {
    throw new DesignError(422, "COLOR_LIMIT_EXCEEDED_USE_2D",
      `Clicker 3D maksimal ${MAX_CLICKER_3D_COLORS} warna filamen. Desain ini memakai ${detectedColorCount} warna dan perlu dialihkan ke Clicker 2D (UV).`,
      [{ field: "category", recommendedCategory: ProductCategory.CLICKER_2D_UV, detectedColorCount }],
    );
  }
  return { artworkColors, filamentColors };
}
