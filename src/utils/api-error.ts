export class ApiError<T extends { field: string } = { field: string; message?: string }> extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: readonly T[],
  ) {
    super(message);
  }
}
