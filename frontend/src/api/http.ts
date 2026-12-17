export interface ApiErrorBody {
  code: string
  details?: unknown
}

export interface ApiResponse<T> {
  status_code: number
  message: string
  data: T | null
  error: ApiErrorBody | null
  request_id: string
  debug?: unknown
}

interface ApiErrorOptions {
  statusCode: number
  code: string
  message: string
  details?: unknown
  requestId: string
}

export class ApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly details?: unknown
  readonly requestId: string

  constructor(options: ApiErrorOptions) {
    super(options.message)
    this.name = 'ApiError'
    this.statusCode = options.statusCode
    this.code = options.code
    this.details = options.details
    this.requestId = options.requestId
  }
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/+$/, '')

function buildUrl(path: string): string {
  return `${apiBaseUrl}/${path.replace(/^\/+/, '')}`
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<ApiResponse<T>> {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(buildUrl(path), {
      ...init,
      headers,
      credentials: init.credentials ?? 'include',
    })
  } catch {
    throw new ApiError({
      statusCode: 0,
      code: 'NETWORK_ERROR',
      message: '网络请求失败，请稍后重试',
      requestId: '',
    })
  }

  let payload: ApiResponse<T> | undefined
  try {
    payload = (await response.json()) as ApiResponse<T>
  } catch {
    payload = undefined
  }

  const requestId = payload?.request_id ?? response.headers.get('X-Request-ID') ?? ''

  if (!payload) {
    throw new ApiError({
      statusCode: response.status,
      code: 'INVALID_RESPONSE',
      message: '服务响应格式不正确',
      requestId,
    })
  }

  if (!response.ok || payload.error || payload.status_code !== response.status) {
    throw new ApiError({
      statusCode: payload.status_code || response.status,
      code: payload.error?.code ?? 'REQUEST_FAILED',
      message: payload.message || '请求处理失败',
      details: payload.error?.details,
      requestId,
    })
  }

  return payload
}
