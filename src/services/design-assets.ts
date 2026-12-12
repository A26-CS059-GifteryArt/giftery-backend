import sharp from "sharp";
import { MAX_ARTWORK_BYTES, MAX_IMAGE_PIXELS } from "../config/production-rules.js";
import { AssetType } from "../generated/prisma/enums.js";
import { detectArtworkMime } from "../utils/artwork-format.js";
import { DesignError } from "../utils/design-error.js";

type DesignFile = Pick<Express.Multer.File, "buffer" | "mimetype">;
export type DesignFiles = Partial<Record<"model3mf" | "previewPng" | "artworkFile" | "modelStl", DesignFile>>;

export type DesignAsset = {
  assetType: AssetType;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  widthPx?: number;
  heightPx?: number;
  dpi?: number;
};

const artworkExtensions: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg",
};

export function invalidFile(field: string, message: string) {
  return new DesignError(400, "INVALID_FILE", message, [{ field, message }]);
}

export function readArtworkFile(buffer: Buffer, declaredMime?: string) {
  const mimeType = detectArtworkMime(buffer);
  const declared = declaredMime === "image/jpg" ? "image/jpeg" : declaredMime;
  if (buffer.length > MAX_ARTWORK_BYTES || !mimeType || !artworkExtensions[mimeType]
    || (declared && declared !== "application/octet-stream" && declared !== mimeType)) {
    throw invalidFile("artworkFile", "Gunakan artwork PNG, JPG, WEBP, atau SVG mandiri maksimal 5 MiB.");
  }
  return { buffer, mimeType, fileName: `artwork.${artworkExtensions[mimeType]}` };
}

function is3mf(buffer: Buffer) {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) return false;
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buffer.length || end + 22 + buffer.readUInt16LE(end + 20) !== buffer.length) return false;
  const directoryOffset = buffer.readUInt32LE(end + 16);
  const directorySize = buffer.readUInt32LE(end + 12);
  if (directoryOffset + directorySize !== end) return false;
  const required = new Set(["[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"]);
  let position = directoryOffset;
  const count = buffer.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    if (position + 46 > end || buffer.readUInt32LE(position) !== 0x02014b50) return false;
    const nameEnd = position + 46 + buffer.readUInt16LE(position + 28);
    if (nameEnd > end) return false;
    required.delete(buffer.toString("utf8", position + 46, nameEnd));
    position = nameEnd + buffer.readUInt16LE(position + 30) + buffer.readUInt16LE(position + 32);
  }
  return position === end && required.size === 0;
}

function isStl(buffer: Buffer) {
  if (buffer.length >= 84) {
    const triangles = buffer.readUInt32LE(80);
    if (triangles > 0 && 84 + triangles * 50 === buffer.length) return true;
  }
  const ascii = buffer.toString("utf8");
  return /^solid(?:[ \t]|\r?\n)/i.test(ascii) && /\bfacet normal\b/i.test(ascii) && /\bendsolid[^\r\n]*\s*$/i.test(ascii);
}

export async function modelAssets(files: DesignFiles) {
  const model3mf = files.model3mf?.buffer;
  if (!model3mf || !is3mf(model3mf)) {
    throw invalidFile("model3mf", "Sertakan file 3MF produksi yang valid.");
  }
  const previewPng = files.previewPng?.buffer;
  if (!previewPng || previewPng.length > MAX_ARTWORK_BYTES || detectArtworkMime(previewPng) !== "image/png") {
    throw invalidFile("previewPng", "Sertakan preview PNG yang valid, maksimal 5 MiB.");
  }

  const png = sharp(previewPng, { limitInputPixels: MAX_IMAGE_PIXELS });
  const preview = await png.metadata().catch(() => { throw invalidFile("previewPng", "Preview PNG tidak bisa dibaca."); });
  await png.resize(1, 1).raw().toBuffer().catch(() => { throw invalidFile("previewPng", "Preview PNG tidak bisa dibaca."); });

  const assets: DesignAsset[] = [
    { assetType: AssetType.THREE_MF, fileName: "model.3mf", mimeType: "model/3mf", buffer: model3mf },
    {
      assetType: AssetType.PREVIEW_PNG, fileName: "preview.png", mimeType: "image/png",
      buffer: previewPng, widthPx: preview.width, heightPx: preview.height,
    },
  ];
  if (files.modelStl) {
    if (!isStl(files.modelStl.buffer)) throw invalidFile("modelStl", "File STL tidak valid.");
    assets.push({ assetType: AssetType.STL, fileName: "model.stl", mimeType: "model/stl", buffer: files.modelStl.buffer });
  }
  return assets;
}
