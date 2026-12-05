import type { RequestHandler } from "express";
import multer from "multer";
import { MAX_ARTWORK_BYTES } from "../config/production-rules.js";
import { failure } from "../utils/api-response.js";
import { detectArtworkMime } from "../utils/artwork-format.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    // Busboy marks a file as truncated when it reaches fileSize.
    fileSize: MAX_ARTWORK_BYTES + 1,
    files: 1,
    fields: 1,
    parts: 3,
    fieldSize: 16,
    fieldNameSize: 32,
  },
}).single("file");

export const uploadArtwork: RequestHandler = (request, response, next) => {
  if (!request.is("multipart/form-data")) {
    response.status(400).json(failure("INVALID_FILE", "Gunakan multipart/form-data dengan field file."));
    return;
  }

  upload(request, response, (error: unknown) => {
    if (error) {
      const message = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
        ? "Ukuran artwork maksimal 5 MB."
        : "Form upload artwork tidak valid. Kirim satu file dan parameter removeWhiteBg opsional.";
      response.status(400).json(failure("INVALID_FILE", message));
      return;
    }

    const file = request.file;
    if (!file?.size) {
      response.status(400).json(failure("INVALID_FILE", "Unggah satu file artwork yang tidak kosong."));
      return;
    }
    if (file.size > MAX_ARTWORK_BYTES) {
      response.status(400).json(failure("INVALID_FILE", "Ukuran artwork maksimal 5 MB."));
      return;
    }

    const mimeType = detectArtworkMime(file.buffer);
    const declaredMime = file.mimetype === "image/jpg" ? "image/jpeg" : file.mimetype;
    if (!mimeType || (declaredMime !== "application/octet-stream" && declaredMime !== mimeType)) {
      response.status(400).json(failure("INVALID_FILE", "Gunakan PNG, JPG, WEBP, atau SVG vektor mandiri yang valid."));
      return;
    }

    const body: Record<string, unknown> = request.body;
    if (Object.keys(body).some((key) => key !== "removeWhiteBg")) {
      response.status(400).json(failure("INVALID_FILE", "Form upload memuat field yang tidak didukung."));
      return;
    }
    const removeWhiteBg = body.removeWhiteBg;
    if (removeWhiteBg !== undefined && removeWhiteBg !== "true" && removeWhiteBg !== "false") {
      const message = "Parameter removeWhiteBg harus bernilai true atau false.";
      response.status(422).json(failure("VALIDATION_ERROR", message, [{ field: "removeWhiteBg", message }]));
      return;
    }

    file.mimetype = mimeType;
    next();
  });
};
