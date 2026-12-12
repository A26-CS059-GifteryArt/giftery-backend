import type { ErrorRequestHandler, RequestHandler } from "express";
import { failure } from "../utils/api-response.js";
import { DesignError } from "../utils/design-error.js";

export const notFound: RequestHandler = (_request, response) => {
  response.status(404).json(failure("NOT_FOUND", "Endpoint tidak ditemukan."));
};

export const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof DesignError) {
    response.status(error.status).json(failure(error.code, error.message, error.details));
    return;
  }

  if (error instanceof Error && "type" in error) {
    if (error.type === "entity.parse.failed") {
      response.status(400).json(failure("INVALID_JSON", "Body JSON tidak valid."));
      return;
    }
    if (error.type === "entity.too.large") {
      response.status(413).json(failure("PAYLOAD_TOO_LARGE", "Ukuran body melebihi batas."));
      return;
    }
  }

  console.error("Request gagal.", error instanceof Error ? error.name : "UnknownError");
  response.status(500).json(failure("INTERNAL_ERROR", "Terjadi kesalahan pada server."));
};
