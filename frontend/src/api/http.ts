import { getAuthBridge } from './auth-bridge'
import { buildApiUrl } from './config'
import { apiFetch } from './transport'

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
  debug?: unknown
}

export class ApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly details?: unknown
  readonly requestId: string
  readonly debug?: unknown

  constructor(options: ApiErrorOptions) {
    super(options.message)
    this.name = 'ApiError'
    this.statusCode = options.statusCode
    this.code = options.code
    this.details = options.details
    this.requestId = options.requestId
    this.debug = options.debug
  }
}

export interface ApiRequestOptions extends RequestInit {
  json?: unknown
  auth?: boolean
  retryOnUnauthorized?: boolean
}

function createApiError(
  statusCode: number,
  payload: Partial<ApiResponse<unknown>> | undefined,
  response: Response,
): ApiError {
  return new ApiError({
    statusCode: payload?.status_code ?? statusCode,
    code: payload?.error?.code ?? 'REQUEST_FAILED',
    message: payload?.message || '请求处理失败',
    details: payload?.error?.details,
    requestId: payload?.request_id ?? response.headers.get('X-Request-ID') ?? '',
    debug: payload?.debug,
  })
}

export async function apiErrorFromResponse(response: Response): Promise<ApiError> {
  let payload: Partial<ApiResponse<unknown>> | undefined
  try {
    payload = (await response.json()) as Partial<ApiResponse<unknown>>
  } catch {
    payload = undefined
  }

  return createApiError(response.status, payload, response)
}

async function executeRequest<T>(
  path: string,
  options: ApiRequestOptions,
  hasRetried: boolean,
): Promise<ApiResponse<T>> {
  const {
    auth = true,
    retryOnUnauthorized = true,
    json,
    headers: inputHeaders,
    body: inputBody,
    ...requestInit
  } = options

  const headers = new Headers(inputHeaders)
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }

  let body = inputBody
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(json)
  }

  if (auth) {
    const accessToken = getAuthBridge().getAccessToken()
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`)
    }
  }

  let response: Response
  try {
    response = await apiFetch(buildApiUrl(path), {
      ...requestInit,
      headers,
      body,
      credentials: requestInit.credentials ?? 'include',
    })
  } catch {
    throw new ApiError({
      statusCode: 0,
      code: 'NETWORK_ERROR',
      message: '网络请求失败，请稍后重试',
      requestId: '',
    })
  }

  if (response.status === 401 && auth && retryOnUnauthorized && !hasRetried) {
    const bridge = getAuthBridge()
    try {
      const refreshedToken = await bridge.refreshAccessToken()
      if (refreshedToken) {
        return executeRequest<T>(path, options, true)
      }
    } catch {
      // The expired-session handler below owns user-facing state cleanup.
    }

    bridge.onAuthExpired()
  }

  let payload: ApiResponse<T> | undefined
  try {
    payload = (await response.json()) as ApiResponse<T>
  } catch {
    payload = undefined
  }

  if (!payload) {
    throw new ApiError({
      statusCode: response.status,
      code: 'INVALID_RESPONSE',
      message: '服务响应格式不正确',
      requestId: response.headers.get('X-Request-ID') ?? '',
    })
  }

  if (!response.ok || payload.error || payload.status_code !== response.status) {
    throw createApiError(response.status, payload, response)
  }

  return payload
}

export function request<T>(path: string, options: ApiRequestOptions = {}): Promise<ApiResponse<T>> {
  return executeRequest<T>(path, options, false)
}

export async function requestData<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const response = await request<T>(path, options)
  if (response.data === null) {
    throw new ApiError({
      statusCode: response.status_code,
      code: 'INVALID_RESPONSE',
      message: '服务响应中没有可用的结果',
      requestId: response.request_id,
    })
  }
  return response.data
}
