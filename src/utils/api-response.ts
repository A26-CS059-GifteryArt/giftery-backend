export function success<T>(data: T) {
  return { success: true, data } as const;
}

export function failure(code: string, message: string, details?: readonly { field: string; message: string }[]) {
  return { success: false, error: { code, message, details } } as const;
}
