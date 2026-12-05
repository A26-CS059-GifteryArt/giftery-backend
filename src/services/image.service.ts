import sharp from "sharp";
import { MAX_CLICKER_3D_COLORS } from "../config/production-rules.js";
import { ProductCategory } from "../generated/prisma/enums.js";

const maxInputPixels = 40_000_000;
const maxAnalysisSide = 512;
const colorDistance = 32;
const minimumCoverage = 0.01;
const targetCoverage = 0.9;
const maxPaletteColors = 32;
const alphaThreshold = 128;

export class ArtworkAnalysisError extends Error {
  constructor(readonly code: "INVALID_FILE" | "VALIDATION_ERROR", message: string) {
    super(message);
  }
}

type Rgb = { red: number; green: number; blue: number };
type ColorTotal = Rgb & { count: number };

function removeWhiteBackground(pixels: Buffer, width: number, height: number) {
  const visited = new Uint8Array(width * height);
  const queue = new Uint32Array(visited.length);
  let end = 0;

  function visit(index: number) {
    if (visited[index]) return;
    visited[index] = 1;
    const offset = index * 4;
    const isLight = Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]) > 220;
    if (pixels[offset + 3] <= alphaThreshold || isLight) {
      pixels[offset + 3] = 0;
      queue[end++] = index;
    }
  }

  // Flood from the edge, so white details enclosed by the artwork remain intact.
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  for (let start = 0; start < end; start++) {
    const index = queue[start];
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index + width < visited.length) visit(index + width);
  }
}

function meanColor(total: ColorTotal): Rgb {
  return {
    red: total.red / total.count,
    green: total.green / total.count,
    blue: total.blue / total.count,
  };
}

function distanceSquared(a: Rgb, b: Rgb) {
  return (a.red - b.red) ** 2 + (a.green - b.green) ** 2 + (a.blue - b.blue) ** 2;
}

function hexColor({ red, green, blue }: Rgb) {
  return "#" + [red, green, blue].map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function dominantPalette(pixels: Buffer) {
  const histogram = new Map<number, ColorTotal>();
  let visible = 0;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset + 3] <= alphaThreshold) continue;
    const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
    // Five bits per channel keeps the histogram bounded while retaining the original channel averages.
    const key = ((red >>> 3) << 10) | ((green >>> 3) << 5) | (blue >>> 3);
    const total = histogram.get(key);
    if (total) {
      total.red += red;
      total.green += green;
      total.blue += blue;
      total.count++;
    } else {
      histogram.set(key, { red, green, blue, count: 1 });
    }
    visible++;
  }

  const clusters: { anchor: Rgb; total: ColorTotal }[] = [];
  const bins = [...histogram.values()].sort((a, b) => b.count - a.count);
  for (const bin of bins) {
    const color = meanColor(bin);
    let nearest: ColorTotal | undefined;
    let bestDistance = colorDistance ** 2;
    for (const cluster of clusters) {
      const distance = distanceSquared(color, cluster.anchor);
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = cluster.total;
      }
    }
    if (nearest) {
      nearest.red += bin.red;
      nearest.green += bin.green;
      nearest.blue += bin.blue;
      nearest.count += bin.count;
    } else {
      clusters.push({ anchor: color, total: { ...bin } });
    }
  }

  const minPixels = Math.ceil(visible * minimumCoverage);
  const palette = new Set<string>();
  let represented = 0;
  clusters.sort((a, b) => b.total.count - a.total.count);
  for (const { total } of clusters) {
    // Ignore minor edge colors once the palette covers the artwork. Diffuse photos
    // may need more groups even when no single shade reaches the usual threshold.
    if (total.count < minPixels && represented >= visible * targetCoverage) break;
    palette.add(hexColor(meanColor(total)));
    represented += total.count;
    if (palette.size === maxPaletteColors) break;
  }
  return [...palette];
}

export async function analyzeArtwork(buffer: Buffer, removeWhiteBg = true) {
  const invalidImage = () => {
    throw new ArtworkAnalysisError("INVALID_FILE", "Artwork tidak bisa dibaca atau melebihi resolusi 40 megapiksel.");
  };
  const image = sharp(buffer, { limitInputPixels: maxInputPixels });
  const metadata = await image.metadata().catch(invalidImage);
  if ((metadata.pages ?? 1) > 1) {
    throw new ArtworkAnalysisError("INVALID_FILE", "Gunakan artwork statis dengan satu frame.");
  }

  const raster = await image
    .autoOrient()
    .resize(maxAnalysisSide, maxAnalysisSide, { fit: "inside", withoutEnlargement: true, kernel: "nearest" })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .catch(invalidImage);

  if (removeWhiteBg) {
    removeWhiteBackground(raster.data, raster.info.width, raster.info.height);
  }
  const dominantColors = dominantPalette(raster.data);
  const detectedColorCount = dominantColors.length;
  if (detectedColorCount === 0) {
    throw new ArtworkAnalysisError("VALIDATION_ERROR", "Artwork kosong. Coba nonaktifkan hapus latar putih atau pilih gambar lain.");
  }

  const eligibleFor3D = detectedColorCount <= MAX_CLICKER_3D_COLORS;
  return {
    widthPx: metadata.autoOrient.width,
    heightPx: metadata.autoOrient.height,
    detectedColorCount,
    dominantColors,
    eligibleFor3D,
    recommendedCategory: eligibleFor3D ? ProductCategory.CLICKER_3D : ProductCategory.CLICKER_2D_UV,
    warningMessage: eligibleFor3D ? undefined
      : `Motif memiliki ${detectedColorCount} warna (melebihi batas ${MAX_CLICKER_3D_COLORS} warna filamen cetak 3D). Disarankan menggunakan Clicker 2D (UV).`,
  };
}
