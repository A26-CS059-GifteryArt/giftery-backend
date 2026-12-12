import { z } from "zod";
import { PhysicalTestStatus, ProductCategory, ReviewStatus } from "../generated/prisma/enums.js";
import { ApiError } from "../utils/api-error.js";

export const adminCredentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value) <= 72),
});

const positiveQueryInt = (max: number) => z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(max));

export const adminDesignFilters = z.object({
  search: z.string().trim().max(120).optional(),
  category: z.enum(ProductCategory).optional(),
  reviewStatus: z.enum(ReviewStatus).optional(),
  page: positiveQueryInt(1_000_000).default(1),
  limit: positiveQueryInt(100).default(20),
});
export type AdminDesignFilters = z.output<typeof adminDesignFilters>;

export const adminReviewUpdate = z.object({
  reviewStatus: z.enum(ReviewStatus),
  digitalCheckPassed: z.boolean(),
  physicalTestStatus: z.enum(PhysicalTestStatus),
  notes: z.string().trim().max(4000).optional(),
});
export type AdminReviewUpdate = z.output<typeof adminReviewUpdate>;

export function parseAdminInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError(422, "VALIDATION_ERROR", "Data yang dikirim tidak valid.", result.error.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      message: issue.message,
    })));
  }
  return result.data;
}
