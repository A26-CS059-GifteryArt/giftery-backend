import sharp from "sharp";
import { MAX_CLICKER_3D_COLORS, MAX_IMAGE_PIXELS } from "../config/production-rules.js";
import { ProductCategory } from "../generated/prisma/enums.js";

import { mmToPixels, uvPlacement, type UvDesignSpec } from "../validators/design.validator.js";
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
  const image = sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS });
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

function baseOutline(spec: UvDesignSpec) {
  const { baseWidthMm: width, baseHeightMm: height } = spec.uvRegistration;
  if (spec.baseOutlineMm) {
    const points = spec.baseOutlineMm.map(([x, y]) => `${x},${-y}`).join(" ");
    return `<polygon points="${points}" vector-effect="non-scaling-stroke"/>`;
  }

  const outlines: Record<Exclude<UvDesignSpec["baseShape"], "Outline">, string> = {
    Disk: '<ellipse rx="0.495" ry="0.495" vector-effect="non-scaling-stroke"/>',
    "Round sq.": '<rect x="-0.495" y="-0.495" width="0.99" height="0.99" rx="0.13" vector-effect="non-scaling-stroke"/>',
    "Six-side": '<polygon points="-0.495,0 -0.25,-0.495 0.25,-0.495 0.495,0 0.25,0.495 -0.25,0.495" vector-effect="non-scaling-stroke"/>',
    Heart: '<path d="M0,.495 C-.16,.32 -.495,.06 -.495,-.19 C-.495,-.49 -.15,-.59 0,-.30 C.15,-.59 .495,-.49 .495,-.19 C.495,.06 .16,.32 0,.495 Z" vector-effect="non-scaling-stroke"/>',
    Pill: `<rect x="-0.495" y="-0.495" width="0.99" height="0.99" rx="${Math.min(width, height) / (2 * width)}" ry="${Math.min(width, height) / (2 * height)}" vector-effect="non-scaling-stroke"/>`,
  };
  if (spec.baseShape === "Outline") throw new Error("Kontur base Outline tidak tersedia.");
  return `<g transform="scale(${width} ${height})">${outlines[spec.baseShape]}</g>`;
}

async function renderUvCanvas(widthMm: number, heightMm: number, dpi: number, contents: string) {
  const widthPx = mmToPixels(widthMm, dpi);
  const heightPx = mmToPixels(heightMm, dpi);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
    width="${widthPx}" height="${heightPx}" viewBox="${-widthMm / 2} ${-heightMm / 2} ${widthMm} ${heightMm}"
    preserveAspectRatio="none">${contents}</svg>`;
  const buffer = await sharp(Buffer.from(svg), { limitInputPixels: MAX_IMAGE_PIXELS }).png().withMetadata({ density: dpi }).toBuffer();
  return { buffer, widthPx, heightPx, dpi };
}

export async function generateUvAssets(
  source: Buffer,
  sourceMime: string,
  spec: UvDesignSpec,
  dimensions: { widthPx: number; heightPx: number },
) {
  const uv = spec.uvRegistration;
  const vector = sourceMime === "image/svg+xml";
  const placement = uvPlacement(uv, dimensions, vector);
  const density = vector
    ? Math.min(100_000, Math.ceil(72 * Math.max(1, placement.widthPx / dimensions.widthPx, placement.heightPx / dimensions.heightPx)))
    : undefined;
  const raster = sharp(source, { limitInputPixels: MAX_IMAGE_PIXELS, density })
    .autoOrient().resize(placement.widthPx, placement.heightPx, { fit: "fill" }).toColourspace("srgb").ensureAlpha();
  let preview: Buffer;
  if (spec.removeWhiteBg) {
    const { data, info } = await raster.raw().toBuffer({ resolveWithObject: true });
    removeWhiteBackground(data, info.width, info.height);
    preview = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  } else {
    preview = await raster.png().toBuffer();
  }

  // SVG's Y-down coordinates must invert the registration's Y-up offset.
  const art = `<g transform="translate(${uv.offsetXMm} ${-uv.offsetYMm}) rotate(${uv.rotationDeg % 360})">
    <image x="${-placement.widthMm / 2}" y="${-placement.heightMm / 2}" width="${placement.widthMm}"
      height="${placement.heightMm}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${preview.toString("base64")}"/>
    </g>`;
  const image = await renderUvCanvas(uv.printAreaWidthMm, uv.printAreaHeightMm, uv.dpi, art);
  const guide = `
    <g fill="none" stroke="#263B56" stroke-width="0.35">${baseOutline(spec)}</g>
    <rect x="${-uv.printAreaWidthMm / 2}" y="${-uv.printAreaHeightMm / 2}" width="${uv.printAreaWidthMm}"
      height="${uv.printAreaHeightMm}" fill="none" stroke="#006A86" stroke-width="0.25" stroke-dasharray="0.8 0.6"/>
    <path d="M -1.4,0 H 1.4 M 0,-1.4 V 1.4" fill="none" stroke="#F11D56" stroke-width="0.3"/>`;
  const overlay = await renderUvCanvas(uv.baseWidthMm, uv.baseHeightMm, uv.dpi, art + guide);
  return { image, overlay };
}
