import { getAuthBridge } from './auth-bridge'
import { buildApiUrl } from './config'
import { ErrorCode } from './error-codes'
import { ApiError, apiErrorFromResponse, type ApiRequestOptions } from './http'
import { apiFetch } from './transport'

/** SSE 帧解析后的统一结构，data 通常为 JSON，也允许纯文本。 */
export interface SseEvent {
  event: string
  data: unknown
}

/**
 * 解析单个 SSE 帧。
 *
 * 为什么不用浏览器 EventSource：
 * - 发送消息需要 POST 请求体；
 * - 需要自定义 Authorization；
 * - 需要 AbortController 停止生成。
 */
function parseSseFrame(rawFrame: string): SseEvent | null {
  const lines = rawFrame.split('\n')
  let event = 'message'
  const dataLines: string[] = []

  for (const line of lines) {
    if (!line || line.startsWith(':')) {
      continue
    }
    if (line.startsWith('event:')) {
      event = line.slice('event:'.length).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).trimStart())
    }
  }

  if (dataLines.length === 0) {
    return null
  }

  const rawData = dataLines.join('\n')
  let data: unknown = rawData
  try {
    data = JSON.parse(rawData) as unknown
  } catch {
    // 非 JSON 的 data 保持字符串，调用方可自行决定如何处理。
  }

  return { event, data }
}

async function openStream(
  path: string,
  options: ApiRequestOptions,
  hasRetried: boolean,
): Promise<Response> {
  const {
    auth = true,
    retryOnUnauthorized = true,
    json,
    headers: inputHeaders,
    body,
    ...init
  } = options
  const headers = new Headers(inputHeaders)
  headers.set('Accept', 'text/event-stream')

  let requestBody = body
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json')
    requestBody = JSON.stringify(json)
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
      ...init,
      headers,
      body: requestBody,
      credentials: init.credentials ?? 'include',
    })
  } catch (error) {
    // 用户主动停止生成时保留 AbortError，页面不需要提示“网络失败”。
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    throw new ApiError({
      statusCode: 0,
      code: ErrorCode.NETWORK_ERROR,
      message: '网络请求失败，请稍后重试',
      requestId: '',
    })
  }

  // 在流真正开始前，401 仍可按普通接口一样刷新一次并重试。
  if (response.status === 401 && auth && retryOnUnauthorized && !hasRetried) {
    const bridge = getAuthBridge()
    try {
      const refreshedToken = await bridge.refreshAccessToken()
      if (refreshedToken) {
        return openStream(path, options, true)
      }
    } catch {
      // 刷新失败时交给下面的 onAuthExpired 清理登录态。
    }
    bridge.onAuthExpired()
  }

  if (!response.ok) {
    throw await apiErrorFromResponse(response)
  }

  return response
}

/**
 * 以异步生成器读取 POST SSE。
 *
 * 使用 buffer 处理任意网络分片，不能假设一次 read() 正好对应一个完整事件；
 * 以空行作为帧边界，兼容 CRLF 和 LF。
 */
export async function* streamSse(
  path: string,
  options: ApiRequestOptions = {},
): AsyncGenerator<SseEvent> {
  const response = await openStream(path, options, false)
  if (!response.body) {
    throw new ApiError({
      statusCode: response.status,
      code: ErrorCode.EMPTY_STREAM,
      message: '服务未返回可读取的流',
      requestId: response.headers.get('X-Request-ID') ?? '',
    })
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const event = parseSseFrame(frame)
        if (event) {
          yield event
        }
        boundary = buffer.indexOf('\n\n')
      }
    }

    // 某些服务端最后一帧可能没有以空行结尾，这里补处理剩余 buffer。
    buffer += decoder.decode()
    if (buffer.trim()) {
      const event = parseSseFrame(buffer.replace(/\r\n/g, '\n'))
      if (event) {
        yield event
      }
    }
  } finally {
    // 无论正常完成还是 AbortController 中断，都释放 reader 锁。
    reader.releaseLock()
  }
}
