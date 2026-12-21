/**
 * 前端领域模型。
 *
 * 所有字段统一使用 camelCase；后端 API JSON 也统一输出 camelCase，前端直接消费。
 */
export type UserStatus = 'active' | 'disabled'

export interface User {
  id: string
  username: string | null
  phone: string | null
  displayName: string
  avatarUrl: string | null
  status: UserStatus
  createdAt: string
}

/**
 * 单会话登录响应。
 * 项目没有 refresh token，只返回唯一的 access token 和用户摘要。
 */
export interface AuthSession {
  accessToken: string
  user: User
}

export type LLMProtocol =
  'openai_chat_completions' | 'openai_responses' | 'anthropic_messages' | 'gemini_generate_content'

export interface LLMDefaultParams {
  temperature: number
  maxTokens: number
  timeoutSeconds?: number
}

export interface LLMConfig {
  id: string
  name: string
  protocol: LLMProtocol
  baseUrl: string
  model: string
  hasApiKey: boolean
  apiKeyLast4: string | null
  defaultParams: LLMDefaultParams
  maxContextTokens: number | null
  isDefault: boolean
  enabled: boolean
  lastTestAt: string | null
  lastTestStatus: 'success' | 'failed' | null
  lastTestMessage: string | null
  createdAt: string
  updatedAt: string
}

export interface LLMConfigInput {
  name: string
  protocol: LLMProtocol
  baseUrl: string
  model: string
  apiKey?: string | null
  defaultParams: LLMDefaultParams
  maxContextTokens: number | null
  isDefault: boolean
  enabled: boolean
}

export interface LLMConfigTestResult {
  success: boolean
  message: string
  latencyMs: number
}

export interface Conversation {
  id: string
  title: string
  llmConfigId: string | null
  llmConfigName: string | null
  lastMessagePreview: string | null
  lastMessageAt: string
  createdAt: string
  updatedAt: string
}

export interface PersonaTemplate {
  key: string
  name: string
  description: string
  highlights: string[]
  version: number
  isDefault: boolean
}

export interface AISettings {
  id: string
  conversationId: string
  aiName: string
  userAlias: string
  personaKey: string
  personaVersion: number
  extraInstructions: string
  createdAt: string
  updatedAt: string
}

export interface AISettingsInput {
  aiName: string
  userAlias: string
  personaKey: string
  extraInstructions: string
}

export type MessageRole = 'user' | 'assistant'
export type MessageStatus =
  'pending' | 'streaming' | 'completed' | 'failed' | 'canceled' | 'interrupted'

export interface MessageUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface MessageMetadata {
  model?: string
  llmConfigName?: string
  personaKey?: string
  personaVersion?: number
  aiSettingsSnapshot?: AISettings
  usage?: MessageUsage
  finishReason?: string | null
  errorCode?: number | null
  errorMessage?: string | null
}

export interface Message {
  id: string
  conversationId: string
  seq: number
  role: MessageRole
  content: string
  status: MessageStatus
  replyToId: string | null
  clientMessageId: string | null
  metadata: MessageMetadata
  createdAt: string
  completedAt: string | null
}

export interface Paginated<T> {
  items: T[]
  nextCursor: string | null
}
