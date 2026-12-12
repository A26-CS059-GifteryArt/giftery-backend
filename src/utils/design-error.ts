export type DesignErrorDetail = {
  field: string;
  message?: string;
  detectedColorCount?: number;
  recommendedCategory?: "CLICKER_2D_UV";
};

export class DesignError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: readonly DesignErrorDetail[],
  ) {
    super(message);
  }
}

export function invalidDesign(field: string, message: string) {
  return new DesignError(422, "VALIDATION_ERROR", message, [{ field, message }]);
}
