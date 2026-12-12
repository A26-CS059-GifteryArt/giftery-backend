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

const mappingFields = {
  variantLabel: z.string().trim().min(1).max(200),
  priceIdr: z.number().int().positive().max(2_147_483_647),
  shopeeUrl: z.string().trim().max(2048).pipe(z.url({ protocol: /^https?$/ })).refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password;
  }, "Tautan Shopee tidak boleh berisi kredensial."),
  isSimulated: z.boolean(),
};

export const adminMappingCreate = z.strictObject({
  ...mappingFields,
  category: z.enum(ProductCategory),
  variantKey: z.string().trim().min(1).max(128),
  isSimulated: z.boolean().default(true),
});
export const adminMappingUpdate = z.strictObject(mappingFields).partial()
  .refine((value) => Object.keys(value).length > 0, "Sertakan setidaknya satu perubahan.");

export type AdminMappingCreate = z.output<typeof adminMappingCreate>;
export type AdminMappingUpdate = z.output<typeof adminMappingUpdate>;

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
