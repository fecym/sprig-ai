import type { Conversation, Paginated } from '@/types/models'

import { request, requestData } from './http'

export interface CreateConversationPayload {
  llm_config_id?: string | null
}

export interface UpdateConversationPayload {
  title?: string
  llm_config_id?: string | null
}

export const conversationsApi = {
  list(): Promise<Paginated<Conversation>> {
    return requestData<Paginated<Conversation>>('conversations')
  },

  create(payload: CreateConversationPayload = {}): Promise<Conversation> {
    return requestData<Conversation>('conversations', {
      method: 'POST',
      json: payload,
    })
  },

  update(id: string, payload: UpdateConversationPayload): Promise<Conversation> {
    return requestData<Conversation>(`conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: payload,
    })
  },

  async remove(id: string): Promise<void> {
    await request<null>(`conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
}
