import { z } from "zod";
import { ApiError } from "../utils/api-error.js";

export const adminCredentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value) <= 72),
});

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
