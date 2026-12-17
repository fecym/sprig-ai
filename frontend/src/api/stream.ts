import { getAuthBridge } from './auth-bridge'
import { buildApiUrl } from './config'
import { ApiError, apiErrorFromResponse, type ApiRequestOptions } from './http'
import { apiFetch } from './transport'

export interface SseEvent {
  event: string
  data: unknown
}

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
    // Plain text SSE payloads remain strings.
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
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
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
        return openStream(path, options, true)
      }
    } catch {
      // Fall through to the expired-session handler.
    }
    bridge.onAuthExpired()
  }

  if (!response.ok) {
    throw await apiErrorFromResponse(response)
  }

  return response
}

export async function* streamSse(
  path: string,
  options: ApiRequestOptions = {},
): AsyncGenerator<SseEvent> {
  const response = await openStream(path, options, false)
  if (!response.body) {
    throw new ApiError({
      statusCode: response.status,
      code: 'EMPTY_STREAM',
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

    buffer += decoder.decode()
    if (buffer.trim()) {
      const event = parseSseFrame(buffer.replace(/\r\n/g, '\n'))
      if (event) {
        yield event
      }
    }
  } finally {
    reader.releaseLock()
  }
}
