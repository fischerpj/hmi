// JsonResponse.ts

import type { JsonResponse } from './types'

export function makeJsonResponse<T>(opts: {
  status?: number
  data?: T
  errorCode?: string
  errorMessage?: string
} = {}): { body: JsonResponse<T>; status: number } {
  const {
    status = 200,
    data = null,
    errorCode = '',
    errorMessage = '',
    duration = 0,
    href = null,
    ref = null,
    version = null,
    content = null
  } = opts

  const isSuccess = status >= 200 && status < 300

  const body: JsonResponse<T> = {
    success: isSuccess,
    error: isSuccess
      ? null
      : {
          code: errorCode || `HTTP_${status}`,
          message: errorMessage || 'Unexpected error',
        },
    data: isSuccess ? data : null,   // ← preserves route data
    duration: isSuccess ? duration : 0,
    href,
    ref,
    version,
    content
  }

  return { body, status }
}
