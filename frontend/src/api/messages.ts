import { getAuthBridge } from './auth-bridge'
import { ErrorCode, isAuthSessionErrorCode } from './error-codes'
import { ApiError, requestData, type ApiResponse } from './http'
import { streamSse } from './stream'
import type {
  Conversation,
  Message,
  MessageSnapshot,
  MessageUsage,
  Paginated,
} from '@/types/models'

export interface SendMessagePayload {
  clientMessageId: string
  content: string
}

export interface StartConversationStreamPayload extends SendMessagePayload {
  /** 草稿态下用户选择的模型；为空时由后端选择当前用户的默认启用配置。 */
  llmConfigId?: string | null
}

/** 前端聊天状态机消费的标准化 SSE 事件。 */
export type MessageStreamEvent =
  | {
      type: 'message.started'
      data: {
        /** 新会话首条消息由后端在一个事务中创建后，通过该字段回传完整会话信息。 */
        conversation?: Conversation
        userMessage: Message
        assistantMessage: Message
      }
    }
  | {
      type: 'message.delta'
      data: {
        messageId: string
        delta: string
      }
    }
  | {
      type: 'message.usage'
      data: MessageUsage & {
        messageId: string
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
          data: sse.data as {
            conversation?: Conversation
            userMessage: Message
            assistantMessage: Message
          },
        }
        break
      case 'message.delta':
        yield { type: 'message.delta', data: sse.data as { messageId: string; delta: string } }
        break
      case 'message.usage':
        yield {
          type: 'message.usage',
          data: sse.data as MessageUsage & { messageId: string },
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

  /**
   * 草稿态发送第一条消息。
   *
   * 后端收到该请求后会在同一个短事务中创建会话、默认人格配置、用户消息、
   * 助手占位消息和快照，然后在事务提交后开始流式生成。
   */
  startConversationStream(
    payload: StartConversationStreamPayload,
    signal?: AbortSignal,
  ): AsyncGenerator<MessageStreamEvent> {
    return mapStreamEvents('chat/stream', {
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

  /**
   * 查看单条助手消息的快照记录。
   *
   * 快照由后端在消息生成过程中自动创建和维护，前端没有“创建快照”接口。
   * 这里只发起只读 GET 请求，并通过嵌套路径同时传递会话 ID 和消息 ID：
   * - 后端据此校验当前用户是否拥有该会话；
   * - 再确认消息属于该会话且角色是 assistant，避免越权读取其他消息快照。
   */
  getSnapshot(conversationId: string, messageId: string): Promise<MessageSnapshot> {
    return requestData<MessageSnapshot>(
      `conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/snapshot`,
    )
  },
}
