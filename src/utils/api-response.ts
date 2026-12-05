export function success<T>(data: T) {
  return { success: true, data } as const;
}

export function failure(code: string, message: string) {
  return { success: false, error: { code, message } } as const;
}
