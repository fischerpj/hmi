// src/types.ts

export type JsonResponse<T = unknown> = {
  success: boolean
  error: {
    code: string
    message: string
  } | null
  data: T | null
  duration: integer
  href: string
  ref: string
  version: string
  content: string
}