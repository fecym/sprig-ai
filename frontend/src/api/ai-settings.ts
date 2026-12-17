import type { AISettings, AISettingsInput } from '@/types/models'

import { requestData } from './http'

export const aiSettingsApi = {
  get(conversationId: string): Promise<AISettings> {
    return requestData<AISettings>(
      `conversations/${encodeURIComponent(conversationId)}/ai-settings`,
    )
  },

  update(conversationId: string, payload: AISettingsInput): Promise<AISettings> {
    return requestData<AISettings>(
      `conversations/${encodeURIComponent(conversationId)}/ai-settings`,
      {
        method: 'PATCH',
        json: payload,
      },
    )
  },

  reset(conversationId: string): Promise<AISettings> {
    return requestData<AISettings>(
      `conversations/${encodeURIComponent(conversationId)}/ai-settings/reset`,
      {
        method: 'POST',
      },
    )
  },
}
