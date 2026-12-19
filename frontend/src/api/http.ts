import { getAuthBridge } from './auth-bridge'
import { buildApiUrl } from './config'
import { ErrorCode } from './error-codes'
import { apiFetch } from './transport'

/**
 * 后端统一响应结构：
 * - code === 0 表示成功；
 * - code !== 0 表示业务/系统异常；
 * - HTTP 状态码仍表达真实协议状态；
 * - 请求追踪 ID 通过响应头 X-Request-ID 返回。
 */
export interface ApiResponse<T> {
  code: number
  message: string
  data: T | null
}

interface ApiErrorOptions {
  statusCode: number
  code: number
  message: string
  data?: unknown
  requestId: string
}

/**
 * 前端统一异常类型。
 *
 * 页面组件只处理 ApiError 的 message/code/requestId，不直接解析原生 HTTP 错误。
 */
export class ApiError extends Error {
  readonly statusCode: number
  readonly code: number
  readonly data?: unknown
  readonly requestId: string

  constructor(options: ApiErrorOptions) {
    super(options.message)
    this.name = 'ApiError'
    this.statusCode = options.statusCode
    this.code = options.code
    this.data = options.data
    this.requestId = options.requestId
  }
}

/**
 * 请求配置在原生 RequestInit 上扩展：
 * - json：自动序列化并设置 Content-Type
 * - auth：是否附带 Bearer Token
 * - retryOnUnauthorized：401 时是否允许刷新后重放一次
 */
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
  const payloadCode = typeof payload?.code === 'number' ? payload.code : ErrorCode.REQUEST_FAILED
  return new ApiError({
    statusCode,
    // HTTP 非 2xx 时即使响应体 code 为 0，也不能当作成功处理。
    code: response.ok
      ? payloadCode
      : payloadCode !== ErrorCode.SUCCESS
        ? payloadCode
        : ErrorCode.REQUEST_FAILED,
    message: payload?.message || '请求处理失败',
    data: payload?.data,
    requestId: response.headers.get('X-Request-ID') ?? '',
  })
}

/** 供 SSE 客户端复用：把非 2xx 响应转换为与普通请求一致的 ApiError。 */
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

  // access token 只存在内存中，由认证桥接模块统一读取。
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
      code: ErrorCode.NETWORK_ERROR,
      message: '网络请求失败，请稍后重试',
      requestId: '',
    })
  }

  // 401 只允许刷新并重放一次，防止 refresh 失败时进入递归请求。
  if (response.status === 401 && auth && retryOnUnauthorized && !hasRetried) {
    const bridge = getAuthBridge()
    try {
      const refreshedToken = await bridge.refreshAccessToken()
      if (refreshedToken) {
        return executeRequest<T>(path, options, true)
      }
    } catch {
      // 刷新失败时交由下面的 onAuthExpired 清理全局登录状态。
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
      code: ErrorCode.INVALID_RESPONSE,
      message: '服务响应格式不正确',
      requestId: response.headers.get('X-Request-ID') ?? '',
    })
  }

  // 只有 HTTP 成功且业务 code === 0 才视为成功。
  if (!response.ok || payload.code !== ErrorCode.SUCCESS) {
    throw createApiError(response.status, payload, response)
  }

  return payload
}

/** 发送请求并返回完整统一响应，适合需要读取 message 的场景。 */
export function request<T>(path: string, options: ApiRequestOptions = {}): Promise<ApiResponse<T>> {
  return executeRequest<T>(path, options, false)
}

/** 发送请求并只返回 data；data=null 视为接口契约异常。 */
export async function requestData<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const response = await request<T>(path, options)
  if (response.data === null) {
    throw new ApiError({
      statusCode: 200,
      code: ErrorCode.INVALID_RESPONSE,
      message: '服务响应中没有可用的结果',
      requestId: '',
    })
  }
  return response.data
}
