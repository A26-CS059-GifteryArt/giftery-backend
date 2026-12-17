import { Router } from "express";
import { z } from "zod";
import type { AppEnv } from "../config/env.js";
import type { Storage } from "../config/storage.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { uploadDesign } from "../middlewares/design-upload.middleware.js";
import { approveDesign, lookupDesign, readDesignPreview, validateDesign } from "../services/design.service.js";
import { success } from "../utils/api-response.js";
import { DesignError, invalidDesign } from "../utils/design-error.js";
import { artworkTokenSchema } from "../validators/design.validator.js";

const approvalFields = z.strictObject({ spec: z.string().min(1), uploadToken: artworkTokenSchema.optional() });

function approvalSpec(input: unknown) {
  const fields = approvalFields.safeParse(input);
  if (!fields.success) {
    throw new DesignError(422, "VALIDATION_ERROR", "Form persetujuan desain tidak valid.", fields.error.issues.map((issue) => ({
      field: issue.path.join(".") || "spec",
      message: issue.message,
    })));
  }

  let spec: unknown;
  try {
    spec = JSON.parse(fields.data.spec);
  } catch {
    throw invalidDesign("spec", "Field spec harus berupa JSON yang valid.");
  }

  const { uploadToken } = fields.data;
  if (uploadToken) {
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) throw invalidDesign("spec", "Field spec harus berupa objek JSON.");
    if ("uploadToken" in spec && spec.uploadToken !== uploadToken) {
      throw invalidDesign("uploadToken", "Upload token pada form dan spesifikasi harus sama.");
    }
    return { ...spec, uploadToken };
  }
  return spec;
}

export function designRoutes(prisma: PrismaClient, storage: Storage, env: AppEnv) {
  const router = Router();
  router.post("/validate", async (request, response) => {
    response.json(success(await validateDesign(prisma, storage, request.body)));
  });
  router.post("/approve", uploadDesign, async (request, response) => {
    const files = request.files as Record<string, Express.Multer.File[]> | undefined;
    const approved = await approveDesign(prisma, storage, approvalSpec(request.body), {
      model3mf: files?.model3mf?.[0],
      previewPng: files?.previewPng?.[0],
      artworkFile: files?.artworkFile?.[0],
      modelStl: files?.modelStl?.[0],
    });
    response.set("Cache-Control", "no-store").status(201).json(success(approved));
  });
  router.get("/:code", async (request, response) => {
    response.json(success(await lookupDesign(prisma, request.params.code)));
  });
  router.get("/:code/preview", async (request, response) => {
    const preview = await readDesignPreview(prisma, env, storage, request.params.code);
    response.type("image/png").set({
      "Cache-Control": "private, max-age=300",
      "Cross-Origin-Resource-Policy": "cross-origin",
    }).send(preview);
  });
  router.get("/:code/preview-model", async (request, response) => {
    const preview = await readDesignPreview(prisma, env, storage, request.params.code, "model");
    response.type("model/3mf").set({
      "Cache-Control": "private, max-age=300",
      "Cross-Origin-Resource-Policy": "cross-origin",
    }).send(preview);
  });
  return router;
}
