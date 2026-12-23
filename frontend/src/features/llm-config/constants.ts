import type { LLMProtocol } from '@/types/models'

export interface LLMProtocolOption {
  label: string
  value: LLMProtocol
  description: string
  baseUrlPlaceholder: string
}

export const LLM_PROTOCOL_OPTIONS: LLMProtocolOption[] = [
  {
    label: 'Chat Completions',
    value: 'chat_completions',
    description: '适用于 OpenAI 及大多数兼容 Chat Completions 的模型服务',
    baseUrlPlaceholder: 'https://api.openai.com/v1',
  },
  {
    label: 'Responses',
    value: 'responses',
    description: '适用于 OpenAI Responses API',
    baseUrlPlaceholder: 'https://api.openai.com/v1',
  },
  // {
  //   label: 'Anthropic Messages',
  //   value: 'anthropic_messages',
  //   description: '适用于 Anthropic Claude Messages API',
  //   baseUrlPlaceholder: 'https://api.anthropic.com',
  // },
  // {
  //   label: 'Gemini Generate Content',
  //   value: 'gemini_generate_content',
  //   description: '适用于 Google Gemini Generate Content API',
  //   baseUrlPlaceholder: 'https://generativelanguage.googleapis.com',
  // },
]

export function getProtocolLabel(protocol: LLMProtocol): string {
  return LLM_PROTOCOL_OPTIONS.find((option) => option.value === protocol)?.label ?? protocol
}

export function getProtocolMeta(protocol: LLMProtocol): LLMProtocolOption {
  return LLM_PROTOCOL_OPTIONS.find((option) => option.value === protocol) ?? LLM_PROTOCOL_OPTIONS[0]
}
