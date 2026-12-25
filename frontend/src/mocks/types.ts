/**
 * Mock 后端内部数据结构。
 *
 * 接口协议统一使用 camelCase，Mock 与真实 FastAPI 返回完全相同的字段格式。
 */
import type {
  AISettings,
  Conversation,
  LLMConfig,
  Message,
  MessageSnapshot,
  PersonaTemplate,
  User,
} from '@/types/models'

export interface MockUserRecord extends User {
  password: string
}

/**
 * 单会话 token 表模拟。
 * 只保存用户、jti 和过期时间。
 */
export interface MockUserTokenRecord {
  userId: string
  jti: string
  expiresAt: string
}

export type MockLLMConfigRecord = LLMConfig & {
  userId: string
}

export type MockConversationRecord = Omit<Conversation, 'llmConfigName' | 'lastMessagePreview'> & {
  userId: string
}

export interface MockDatabase {
  version: number
  users: MockUserRecord[]
  userTokens: MockUserTokenRecord[]
  llmConfigs: MockLLMConfigRecord[]
  conversations: MockConversationRecord[]
  aiSettings: AISettings[]
  messages: Message[]
  /**
   * Mock 后端模拟的 message_snapshots 表。
   *
   * 快照由 Mock 服务在生成开始、结束和取消时自动维护，前端只通过只读接口查询；
   * 表中不重复保存 conversationId，会话归属通过 messageId -> messages.conversationId 确定。
   */
  messageSnapshots: MessageSnapshot[]
  personaTemplates: PersonaTemplate[]
}
