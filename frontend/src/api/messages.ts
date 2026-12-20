import { getAuthBridge } from './auth-bridge'
import { ErrorCode, isAuthSessionErrorCode } from './error-codes'
import { ApiError, requestData, type ApiResponse } from './http'
import { streamSse } from './stream'
import type { Message, MessageUsage, Paginated } from '@/types/models'

export interface SendMessagePayload {
  client_message_id: string
  content: string
}

/** 前端聊天状态机消费的标准化 SSE 事件。 */
export type MessageStreamEvent =
  | {
      type: 'message.started'
      data: {
        user_message: Message
        assistant_message: Message
      }
    }
  | {
      type: 'message.delta'
      data: {
        message_id: string
        delta: string
      }
    }
  | {
      type: 'message.usage'
      data: MessageUsage & {
        message_id: string
      }
    }
  | {
      type: 'message.completed'
      data: {
        message: Message
      }
    }

function streamErrorFromPayload(data: unknown): ApiError {
  const payload = data as Partial<ApiResponse<unknown>> | undefined
  const code = typeof payload?.code === 'number' ? payload.code : ErrorCode.LLM_UPSTREAM_ERROR

  return new ApiError({
    // SSE 已经开始后 HTTP 状态无法再修改；超时映射为 504，其余上游异常映射为 502。
    statusCode: code === ErrorCode.LLM_UPSTREAM_TIMEOUT ? 504 : 502,
    code,
    message: payload?.message ?? 'AI 回复生成失败',
    data: payload?.data,
    requestId: '',
  })
}

/**
 * 把通用 SSE 事件映射为聊天事件。
 *
 * 页面层不需要知道后端用了哪个模型厂商或什么响应协议；
 * message.failed 会转换为统一的 ApiError，由聊天 Composable 标记消息失败。
 */
async function* mapStreamEvents(
  path: string,
  options: { method: string; json?: unknown; signal?: AbortSignal },
): AsyncGenerator<MessageStreamEvent> {
  for await (const sse of streamSse(path, {
    method: options.method,
    json: options.json,
    signal: options.signal,
  })) {
    switch (sse.event) {
      case 'message.started':
        yield {
          type: 'message.started',
          data: sse.data as { user_message: Message; assistant_message: Message },
        }
        break
      case 'message.delta':
        yield { type: 'message.delta', data: sse.data as { message_id: string; delta: string } }
        break
      case 'message.usage':
        yield {
          type: 'message.usage',
          data: sse.data as MessageUsage & { message_id: string },
        }
        break
      case 'message.completed':
        yield {
          type: 'message.completed',
          data: sse.data as { message: Message },
        }
        break
      case 'message.failed': {
        const error = streamErrorFromPayload(sse.data)
        // SSE 已建立后 HTTP 401 无法再触发，若后端报告会话失效，这里主动清理登录态。
        if (isAuthSessionErrorCode(error.code)) {
          getAuthBridge().onAuthExpired()
        }
        throw error
      }
      default:
        // 忽略未知事件，方便后端以后增加非破坏性的新事件。
        break
    }
  }
}

export const messagesApi = {
  list(
    conversationId: string,
    options: { cursor?: string | null; limit?: number } = {},
  ): Promise<Paginated<Message>> {
    const search = new URLSearchParams()
    if (options.cursor) {
      search.set('cursor', options.cursor)
    }
    if (options.limit) {
      search.set('limit', String(options.limit))
    }
    const query = search.toString()
    const suffix = query ? `?${query}` : ''
    return requestData<Paginated<Message>>(
      `conversations/${encodeURIComponent(conversationId)}/messages${suffix}`,
    )
  },

  sendMessageStream(
    conversationId: string,
    payload: SendMessagePayload,
    signal?: AbortSignal,
  ): AsyncGenerator<MessageStreamEvent> {
    return mapStreamEvents(`conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      json: payload,
      signal,
    })
  },

  retryMessageStream(
    conversationId: string,
    messageId: string,
    signal?: AbortSignal,
  ): AsyncGenerator<MessageStreamEvent> {
    return mapStreamEvents(
      `conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/retry`,
      { method: 'POST', signal },
    )
  },

  cancelMessage(conversationId: string, messageId: string): Promise<Message> {
    return requestData<Message>(
      `conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/cancel`,
      { method: 'POST' },
    )
  },
}
