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

export interface MockUserTokenRecord {
  id: string
  user_id: string
  refresh_jti: string
  issued_at: string
  refresh_expires_at: string
  revoked_at: string | null
  revoke_reason: string | null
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
