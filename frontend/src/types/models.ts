export type UserStatus = 'active' | 'disabled'

export interface User {
  id: string
  username: string | null
  phone: string | null
  display_name: string
  avatar_url: string | null
  status: UserStatus
  created_at: string
}

/**
 * 单会话登录响应。
 * 项目没有 refresh token，只返回唯一的 access token 和用户摘要。
 */
export interface AuthSession {
  access_token: string
  user: User
}

export type LLMProtocol =
  'openai_chat_completions' | 'openai_responses' | 'anthropic_messages' | 'gemini_generate_content'

export interface LLMDefaultParams {
  temperature: number
  max_tokens: number
  timeout_seconds?: number
}

export interface LLMConfig {
  id: string
  name: string
  protocol: LLMProtocol
  base_url: string
  model: string
  has_api_key: boolean
  api_key_last4: string | null
  default_params: LLMDefaultParams
  max_context_tokens: number | null
  is_default: boolean
  enabled: boolean
  last_test_at: string | null
  last_test_status: 'success' | 'failed' | null
  last_test_message: string | null
  created_at: string
  updated_at: string
}

export interface LLMConfigInput {
  name: string
  protocol: LLMProtocol
  base_url: string
  model: string
  api_key?: string | null
  default_params: LLMDefaultParams
  max_context_tokens: number | null
  is_default: boolean
  enabled: boolean
}

export interface LLMConfigTestResult {
  success: boolean
  message: string
  latency_ms: number
}

export interface Conversation {
  id: string
  title: string
  llm_config_id: string | null
  llm_config_name: string | null
  last_message_preview: string | null
  last_message_at: string
  created_at: string
  updated_at: string
}

export interface PersonaTemplate {
  key: string
  name: string
  description: string
  highlights: string[]
  version: number
  is_default: boolean
}

export interface AISettings {
  id: string
  conversation_id: string
  ai_name: string
  user_alias: string
  persona_key: string
  persona_version: number
  extra_instructions: string
  created_at: string
  updated_at: string
}

export interface AISettingsInput {
  ai_name: string
  user_alias: string
  persona_key: string
  extra_instructions: string
}

export type MessageRole = 'user' | 'assistant'
export type MessageStatus =
  'pending' | 'streaming' | 'completed' | 'failed' | 'canceled' | 'interrupted'

export interface MessageUsage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

export interface MessageMetadata {
  model?: string
  llm_config_name?: string
  persona_key?: string
  persona_version?: number
  ai_settings_snapshot?: AISettings
  usage?: MessageUsage
  finish_reason?: string | null
  error_code?: number | null
  error_message?: string | null
}

export interface Message {
  id: string
  conversation_id: string
  seq: number
  role: MessageRole
  content: string
  status: MessageStatus
  reply_to_id: string | null
  client_message_id: string | null
  metadata: MessageMetadata
  created_at: string
  completed_at: string | null
}

export interface Paginated<T> {
  items: T[]
  next_cursor: string | null
}
