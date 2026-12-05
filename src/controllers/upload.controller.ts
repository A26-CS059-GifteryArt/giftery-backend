import { randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import type { Storage } from "../config/storage.js";
import { analyzeArtwork, ArtworkAnalysisError } from "../services/image.service.js";
import { failure, success } from "../utils/api-response.js";

export function artworkUploadController(storage: Storage): RequestHandler {
  return async (request, response) => {
    const file = request.file;
    if (!file) throw new Error("Artwork upload middleware tidak menyediakan file.");

    response.set("Cache-Control", "no-store");

    let analysis: Awaited<ReturnType<typeof analyzeArtwork>>;
    try {
      analysis = await analyzeArtwork(file.buffer, request.body.removeWhiteBg !== "false");
    } catch (error) {
      if (!(error instanceof ArtworkAnalysisError)) throw error;
      const status = error.code === "INVALID_FILE" ? 400 : 422;
      response.status(status).json(failure(error.code, error.message, [{ field: "file", message: error.message }]));
      return;
    }

    const uploadToken = `tmp_art_${randomBytes(16).toString("hex")}`;
    try {
      await storage.upload(`uploads/artwork/${uploadToken}`, file.buffer, file.mimetype);
    } catch (error) {
      console.error("Gagal menyimpan artwork.", error instanceof Error ? error.name : "UnknownError");
      response.status(503).json(failure("STORAGE_UNAVAILABLE", "Artwork belum dapat disimpan. Coba lagi."));
      return;
    }

    response.json(success({
      uploadToken,
      fileName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      ...analysis,
    }));
  };
}
