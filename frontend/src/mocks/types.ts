import type {
  AISettings,
  Conversation,
  LLMConfig,
  Message,
  PersonaTemplate,
  User,
} from '@/types/models'

export interface MockUserRecord extends User {
  password: string
}

/**
 * 单会话 token 表模拟。
 * 与后端 user_token 表保持一致，只保存用户、jti 和过期时间。
 */
export interface MockUserTokenRecord {
  user_id: string
  jti: string
  expires_at: string
}

export type MockLLMConfigRecord = LLMConfig & {
  user_id: string
}

export type MockConversationRecord = Omit<
  Conversation,
  'llm_config_name' | 'last_message_preview'
> & {
  user_id: string
}

export interface MockDatabase {
  version: number
  users: MockUserRecord[]
  user_tokens: MockUserTokenRecord[]
  llm_configs: MockLLMConfigRecord[]
  conversations: MockConversationRecord[]
  ai_settings: AISettings[]
  messages: Message[]
  persona_templates: PersonaTemplate[]
}
