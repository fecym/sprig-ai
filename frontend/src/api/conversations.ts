import type { Conversation, PageResult } from '@/types/models'

import { request, requestData } from './http'

export interface UpdateConversationPayload {
  title?: string
  llmConfigId?: string | null
}

export interface ConversationListParams {
  /** 页码，从 1 开始。 */
  page?: number
  /** 每页数量，由调用方按场景传入。 */
  size?: number
}

/**
 * 会话读写接口。
 *
 * 按照 DeepSeek 式交互，前端不会提前创建空会话；第一条消息通过
 * messagesApi.startConversationStream 在后端事务中一并创建会话、配置、消息和快照。
 */
export const conversationsApi = {
  list(options: ConversationListParams = {}): Promise<PageResult<Conversation>> {
    const search = new URLSearchParams()
    search.set('page', String(options.page ?? 1))
    search.set('size', String(options.size ?? 10))
    return requestData<PageResult<Conversation>>(`conversations?${search.toString()}`)
  },

  update(id: string, payload: UpdateConversationPayload): Promise<Conversation> {
    return requestData<Conversation>(`conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: payload,
    })
  },

  /** 软删除会话；后端保留关联消息、配置和快照，只把会话从正常查询中隐藏。 */
  async remove(id: string): Promise<void> {
    await request<null>(`conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
}
