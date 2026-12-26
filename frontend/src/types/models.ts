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
  'chat_completions' | 'responses' /*| 'anthropic_messages' | 'gemini_generate_content'*/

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

/** 会话生命周期状态；删除采用软删除，status=deleted 时正常接口不再返回该会话。 */
export type ConversationStatus = 'active' | 'archived' | 'deleted'

export interface Conversation {
  id: string
  /** 初始会话没有标题；第一条助手回复完成后由后端从回复内容自动提取，用户也可手动修改。 */
  title: string | null
  status: ConversationStatus
  /** 软删除时间；非空仅表示已删除，消息、配置和快照仍保留在数据库中。 */
  deletedAt: string | null
  /** 归档时间预留字段，当前第一阶段不提供归档业务。 */
  archivedAt: string | null
  llmConfigId: string | null
  llmConfigName: string | null
  lastMessagePreview: string | null
  lastMessageAt: string | null
  createdAt: string
  updatedAt: string
}

/**
 * 通用页码分页结果。
 *
 * 会话列表接口约定使用 `{ total, list }`，不沿用消息/快照列表的游标结构。
 */
export interface PageResult<T> {
  total: number
  list: T[]
}

export interface PersonaTemplate {
  key: string
  name: string
  description: string
  highlights: string[]
  /** 会话人格提示词的可编辑模板内容；旧 Mock 数据可能暂时没有，展示时回退到 description。 */
  personaPrompt?: string
  version?: number
  isDefault: boolean
}

export interface AISettings {
  id: string
  conversationId: string
  aiName: string
  userAlias: string
  personaKey: string
  /** 当前会话实际使用的人格提示词副本，可从模板复制后单独调整。 */
  personaPrompt: string
  createdAt: string
  updatedAt: string
}

export interface AISettingsInput {
  aiName: string
  userAlias: string
  personaKey: string
  /** 用户没有调整人格提示词时可以不传，后端保留或继续使用模板默认内容。 */
  personaPrompt?: string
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

/**
 * 助手消息快照记录。
 *
 * 快照由后端在消息生成过程中创建和维护，前端只读取展示。
 * 它记录该条回复生成时实际使用的模型、人格、称呼、参数和用量，
 * 后续修改当前会话配置不会影响历史消息已经保存的快照。
 */
export interface MessageSnapshot {
  /** 快照记录 ID，用于页面展示和问题排查。 */
  id: string
  /** 对应的助手消息 ID；快照与消息一对一，通过它关联所属会话。 */
  messageId: string

  // 以下字段是生成开始时固化的 LLM 配置副本。
  // llmConfigId 仅用于追踪来源，不保证当前配置仍然存在，因此可能为空。
  llmConfigId: string | null
  llmConfigName: string | null
  protocol: LLMProtocol | null
  model: string | null
  /** 本次生成实际使用的 temperature、maxTokens 等参数。 */
  modelParams: Record<string, unknown>

  // 以下字段是生成开始时固化的人格配置副本。
  // personaPrompt 只保存会话中可见/可编辑的人格内容，不包含服务端固定安全规则。
  personaKey: string | null
  personaPrompt: string | null
  aiName: string | null
  userAlias: string | null

  // Token 用量由后端在生成完成、失败或中断时补齐。
  promptTokens: number
  completionTokens: number
  totalTokens: number

  // 结果与诊断字段用于解释回复如何结束；正常完成时错误字段为空。
  finishReason: string | null
  errorCode: number | null
  errorMessage: string | null

  /** 快照创建时间，通常对应生成开始时间。 */
  createdAt: string
  /** 快照最近更新时间，用于反映最终结果字段是否已经补齐。 */
  updatedAt: string
}

/**
 * 快照列表项。
 *
 * 数据库中的 message_snapshots 不冗余保存会话信息，但列表页需要展示“属于哪个会话、
 * 对应哪条回复”。因此列表接口在快照字段之外，由后端关联 messages 和 conversations
 * 后补充以下只读展示字段，前端不需要再逐条请求会话或消息。
 */
export interface MessageSnapshotListItem extends MessageSnapshot {
  /** 消息所属会话 ID；弹窗详情按 messageId 查询，该字段用于标识快照归属。 */
  conversationId: string
  /** 所属会话标题；会话改名后列表展示当前标题，不影响历史快照本体。 */
  conversationTitle: string
  /** 助手消息正文摘要，帮助用户识别这是哪一条回复。 */
  messagePreview: string
  /** 助手消息当前状态，用于在列表中区分生成完成、失败、取消或生成中。 */
  messageStatus: MessageStatus
}

export interface Paginated<T> {
  items: T[]
  nextCursor: string | null
}
