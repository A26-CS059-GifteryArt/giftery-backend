import { ApiError } from "./api-error.js";

export type DesignErrorDetail = {
  field: string;
  message?: string;
  detectedColorCount?: number;
  recommendedCategory?: "CLICKER_2D_UV";
};

export class DesignError extends ApiError<DesignErrorDetail> {}

export function invalidDesign(field: string, message: string) {
  return new DesignError(422, "VALIDATION_ERROR", message, [{ field, message }]);
}
