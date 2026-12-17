import { ApiError, requestData, type ApiResponse } from './http'
import { streamSse } from './stream'
import type { Message, MessageUsage, Paginated } from '@/types/models'

export interface SendMessagePayload {
  client_message_id: string
  content: string
}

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
  return new ApiError({
    statusCode: payload?.status_code ?? 502,
    code: payload?.error?.code ?? 'LLM_UPSTREAM_ERROR',
    message: payload?.message ?? 'AI 回复生成失败',
    details: payload?.error?.details,
    requestId: payload?.request_id ?? '',
    debug: payload?.debug,
  })
}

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
      case 'message.failed':
        throw streamErrorFromPayload(sse.data)
      default:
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
