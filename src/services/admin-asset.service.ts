import type { AppEnv } from "../config/env.js";
import { storageForDriver, type Storage } from "../config/storage.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { AssetType, DesignStatus } from "../generated/prisma/enums.js";
import { ApiError } from "../utils/api-error.js";
import { adminDesignCode, designNotFound } from "./admin-design.service.js";

function assetNotFound() {
  return new ApiError(404, "ASSET_NOT_FOUND", "Berkas produksi tidak ditemukan untuk desain ini.");
}

export async function adminAssetDownload(prisma: PrismaClient, env: AppEnv, storage: Storage, code: string, id: string) {
  const design = await prisma.design.findUnique({
    where: { designCode: adminDesignCode(code), status: DesignStatus.APPROVED_FINAL },
    select: {
      assets: {
        where: { id },
        select: { assetType: true, fileName: true, mimeType: true, sizeBytes: true, storageDriver: true, storageKey: true },
      },
    },
  });
  if (!design) throw designNotFound();
  const asset = design.assets[0];
  if (!asset) throw assetNotFound();

  const assetStorage = storageForDriver(env, storage, asset.storageDriver);
  if (!assetStorage) throw new ApiError(503, "STORAGE_UNAVAILABLE", "Driver penyimpanan berkas belum tersedia.");

  const inlineAsset = asset.assetType === AssetType.ALIGNMENT_OVERLAY || asset.assetType === AssetType.PREVIEW_PNG;
  const attachment = inlineAsset ? undefined : asset.fileName;
  const download = await assetStorage.download(asset.storageKey, attachment).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") throw assetNotFound();
    throw new ApiError(503, "STORAGE_UNAVAILABLE", "Penyimpanan berkas belum dapat diakses.");
  });
  return { download, fileName: asset.fileName, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes };
}
