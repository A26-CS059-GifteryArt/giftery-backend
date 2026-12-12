export function success<T>(data: T) {
  return { success: true, data } as const;
}

export function failure<T extends { field: string }>(code: string, message: string, details?: readonly T[]) {
  return { success: false, error: { code, message, details } } as const;
}
