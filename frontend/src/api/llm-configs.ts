import type { LLMConfig, LLMConfigInput, LLMConfigTestResult } from '@/types/models'

import { request, requestData } from './http'

export const llmConfigsApi = {
  /** 后端一次性返回当前用户的完整 LLM 配置数组，不使用分页包装。 */
  list(): Promise<LLMConfig[]> {
    return requestData<LLMConfig[]>('llm-configs')
  },

  create(payload: LLMConfigInput): Promise<LLMConfig> {
    return requestData<LLMConfig>('llm-configs', {
      method: 'POST',
      json: payload,
    })
  },

  /**
   * 更新配置。
   * apiKey 不传/空串表示保留原密钥，非空字符串表示替换，null 表示清除。
   */
  update(id: string, payload: Partial<LLMConfigInput>): Promise<LLMConfig> {
    return requestData<LLMConfig>(`llm-configs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: payload,
    })
  },

  async remove(id: string): Promise<void> {
    await request<null>(`llm-configs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  test(id: string): Promise<LLMConfigTestResult> {
    return requestData<LLMConfigTestResult>(`llm-configs/${encodeURIComponent(id)}/test`, {
      method: 'POST',
    })
  },
}
