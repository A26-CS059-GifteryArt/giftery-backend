import type { RequestHandler } from "express";
import multer from "multer";
import { MAX_DESIGN_MODEL_BYTES } from "../config/production-rules.js";
import { failure } from "../utils/api-response.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DESIGN_MODEL_BYTES + 1, files: 4, fields: 2, fieldSize: 256 * 1024, parts: 7 },
}).fields([
  { name: "model3mf", maxCount: 1 },
  { name: "previewPng", maxCount: 1 },
  { name: "artworkFile", maxCount: 1 },
  { name: "modelStl", maxCount: 1 },
]);

export const uploadDesign: RequestHandler = (request, response, next) => {
  if (!request.is("multipart/form-data")) {
    response.status(400).json(failure("INVALID_FILE", "Gunakan multipart/form-data untuk menyetujui desain."));
    return;
  }
  upload(request, response, (error: unknown) => {
    if (error) {
      const oversized = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE";
      const message = oversized ? "Ukuran file model maksimal 20 MiB." : "Form persetujuan desain tidak valid.";
      response.status(400).json(failure("INVALID_FILE", message));
      return;
    }
    next();
  });
};
