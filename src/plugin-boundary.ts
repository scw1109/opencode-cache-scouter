export function safeRun(scope: string, action: () => void): void {
  try {
    action()
  } catch (error: unknown) {
    // no-excuse-ok: catch — plugin boundaries must isolate host failures
    logBoundaryError(scope, error)
  }
}

export function safeDispose(scope: string, dispose: () => void): void {
  try {
    dispose()
  } catch (error: unknown) {
    // no-excuse-ok: catch — cleanup failures must not prevent remaining disposal
    logBoundaryError(scope, error)
  }
}

export function logBoundaryError(scope: string, error: unknown): void {
  console.error(`[cache-scouter] ${scope}: ${formatErrorMessage(error)}`)
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message.length === 0 ? error.name : error.message
  return typeof error === "string" ? error : String(error)
}
