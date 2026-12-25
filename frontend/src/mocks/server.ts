/**
 * 前端开发环境的 Mock HTTP 服务。
 *
 * 该文件只在 VITE_USE_MOCKS=true 时动态加载，用来在 fetch 层模拟真实 FastAPI：
 * 返回相同的统一响应结构、错误码、分页结构和 Post SSE 事件。
 * 正式业务接口接入后，页面和 API 模块无需修改，只需关闭 Mock 开关。
 */
import { apiBaseUrl } from '@/api/config'
import { ErrorCode } from '@/api/error-codes'
import type {
  AISettings,
  AISettingsInput,
  AuthSession,
  Conversation,
  LLMConfig,
  LLMConfigInput,
  LLMConfigTestResult,
  Message,
  MessageSnapshot,
  MessageSnapshotListItem,
  MessageUsage,
  User,
} from '@/types/models'

import {
  createDefaultAISettings,
  ensureMockDatabase,
  loadMockDatabase,
  saveMockDatabase,
} from './database'
import { buildMockReply } from './reply'
import { buildMockPersonaPrompt } from './personas'
import type {
  MockConversationRecord,
  MockDatabase,
  MockLLMConfigRecord,
  MockUserRecord,
  MockUserTokenRecord,
} from './types'

const ACCESS_TOKEN_PREFIX = 'mock-access.'
const cancelledMessageIds = new Set<string>()
const encoder = new TextEncoder()

class MockHttpError extends Error {
  readonly statusCode: number
  readonly code: number
  readonly data?: unknown

  constructor(statusCode: number, code: number, message: string, data?: unknown) {
    super(message)
    this.name = 'MockHttpError'
    this.statusCode = statusCode
    this.code = code
    this.data = data
  }
}

function nowIso(): string {
  return new Date().toISOString()
}

function nextId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`
}

function nextRequestId(): string {
  return `req_${crypto.randomUUID().replaceAll('-', '')}`
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

function getRequestId(init?: RequestInit): string {
  const incoming = new Headers(init?.headers).get('X-Request-ID')?.trim()
  return incoming || nextRequestId()
}

function getApiPath(input: string): string {
  const url = new URL(input, window.location.origin)
  const normalizedBase = apiBaseUrl.startsWith('http')
    ? new URL(apiBaseUrl).pathname.replace(/\/+$/, '')
    : apiBaseUrl.replace(/\/+$/, '')

  let path = url.pathname
  if (normalizedBase && path.startsWith(normalizedBase)) {
    path = path.slice(normalizedBase.length)
  }
  return path || '/'
}

function parseBody<T>(init?: RequestInit): T {
  if (typeof init?.body !== 'string' || !init.body.trim()) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '请求体不能为空')
  }

  try {
    return JSON.parse(init.body) as T
  } catch {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '请求体不是有效的 JSON')
  }
}

function getBearerToken(init?: RequestInit): string | null {
  const authorization = new Headers(init?.headers).get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return null
  }
  return authorization.slice('Bearer '.length).trim()
}

function toPublicUser(user: MockUserRecord): User {
  return {
    id: user.id,
    username: user.username,
    phone: user.phone,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    status: user.status,
    createdAt: user.createdAt,
  }
}

function toPublicLLMConfig(config: MockLLMConfigRecord): LLMConfig {
  return {
    id: config.id,
    name: config.name,
    protocol: config.protocol,
    baseUrl: config.baseUrl,
    model: config.model,
    hasApiKey: config.hasApiKey,
    apiKeyLast4: config.apiKeyLast4,
    defaultParams: config.defaultParams,
    maxContextTokens: config.maxContextTokens,
    isDefault: config.isDefault,
    enabled: config.enabled,
    lastTestAt: config.lastTestAt,
    lastTestStatus: config.lastTestStatus,
    lastTestMessage: config.lastTestMessage,
    createdAt: config.createdAt,
    updatedAt: config.updatedAt,
  }
}

function serializeConversation(
  conversation: MockConversationRecord,
  database: MockDatabase,
): Conversation {
  const config = database.llmConfigs.find((item) => item.id === conversation.llmConfigId)
  const latestMessage = [...database.messages]
    .filter((message) => message.conversationId === conversation.id)
    .sort((left, right) => right.seq - left.seq)[0]

  let preview: string | null = null
  if (latestMessage) {
    if (latestMessage.status === 'streaming' || latestMessage.status === 'pending') {
      preview = '正在生成回复…'
    } else {
      const normalized = latestMessage.content.replace(/\s+/g, ' ').trim()
      preview = normalized ? normalized.slice(0, 56) : null
    }
  }

  return {
    id: conversation.id,
    title: conversation.title,
    llmConfigId: conversation.llmConfigId,
    llmConfigName: config?.name ?? null,
    lastMessagePreview: preview,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  }
}

function successResponse<T>(
  data: T,
  requestId: string,
  status = 200,
  message = 'success',
): Response {
  return new Response(
    JSON.stringify({
      code: ErrorCode.SUCCESS,
      message,
      data,
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': requestId,
      },
    },
  )
}

function errorResponse(
  status: number,
  code: number,
  message: string,
  data: unknown,
  requestId: string,
): Response {
  return new Response(
    JSON.stringify({
      code,
      message,
      data: data ?? null,
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': requestId,
      },
    },
  )
}

function normalizePhone(phone: string | null | undefined): string | null {
  const value = phone?.replace(/[\s-]/g, '').trim() ?? ''
  return value || null
}

function findUserByUsernameOrPhone(
  database: MockDatabase,
  loginName: string,
): MockUserRecord | undefined {
  const normalized = loginName.trim()
  const normalizedPhone = normalizePhone(normalized)
  return database.users.find(
    (user) =>
      user.username?.toLowerCase() === normalized.toLowerCase() ||
      (normalizedPhone !== null && user.phone === normalizedPhone),
  )
}

function requireAuth(database: MockDatabase, init?: RequestInit): MockUserRecord {
  const accessToken = getBearerToken(init)
  if (!accessToken?.startsWith(ACCESS_TOKEN_PREFIX)) {
    throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_INVALID, '登录状态无效，请重新登录')
  }

  // Mock token 格式：mock-access.<userId>.<jti>。
  const raw = accessToken.slice(ACCESS_TOKEN_PREFIX.length)
  const separatorIndex = raw.indexOf('.')
  const userId = separatorIndex >= 0 ? raw.slice(0, separatorIndex) : ''
  const jti = separatorIndex >= 0 ? raw.slice(separatorIndex + 1) : ''
  if (!userId || !jti) {
    throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_INVALID, '登录状态无效，请重新登录')
  }

  const user = database.users.find((item) => item.id === userId)
  if (!user) {
    throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_INVALID, '登录状态无效，请重新登录')
  }

  // 单会话：每个用户只保留一条 user_token；新登录会替换 jti。
  // 旧 token 的 jti 与当前 user_token 不一致时，直接视为会话已被替换。
  const token = database.userTokens.find((item) => item.userId === userId)
  if (!token || token.jti !== jti) {
    throw new MockHttpError(401, ErrorCode.AUTH_SESSION_REVOKED, '登录状态已失效，请重新登录')
  }
  if (new Date(token.expiresAt).getTime() <= Date.now()) {
    throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_EXPIRED, '登录状态已过期，请重新登录')
  }
  if (user.status !== 'active') {
    throw new MockHttpError(403, ErrorCode.ACCOUNT_DISABLED, '账号当前不可用')
  }
  return user
}

/**
 * 创建单会话 token 记录。
 *
 * 单账号只保留一条 user_token：
 * - 重新登录会覆盖旧记录的 jti 和 expiresAt；
 * - 旧 JWT 的 jti 与数据库不一致，立即失效；
 * - 没有 refresh token，过期后直接重新登录。
 */
function issueSession(database: MockDatabase, user: MockUserRecord): AuthSession {
  const now = Date.now()
  const expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString()
  const token: MockUserTokenRecord = {
    userId: user.id,
    jti: nextId('jti'),
    expiresAt: expiresAt,
  }

  database.userTokens = database.userTokens.filter((item) => item.userId !== user.id)
  database.userTokens.push(token)
  saveMockDatabase(database)

  return {
    accessToken: `${ACCESS_TOKEN_PREFIX}${user.id}.${token.jti}`,
    user: toPublicUser(user),
  }
}

function getConversationForUser(
  database: MockDatabase,
  user: MockUserRecord,
  conversationId: string,
): MockConversationRecord {
  const conversation = database.conversations.find(
    (item) => item.id === conversationId && item.userId === user.id,
  )
  if (!conversation) {
    throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '会话不存在')
  }
  return conversation
}

function getAISettingsForConversation(database: MockDatabase, conversationId: string): AISettings {
  const settings = database.aiSettings.find((item) => item.conversationId === conversationId)
  if (!settings) {
    throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, 'AI 设置不存在')
  }
  return settings
}

function validateLLMConfigInput(body: LLMConfigInput): void {
  const protocols = ['chat_completions', 'responses']
  if (!body.name?.trim() || body.name.trim().length > 100) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '配置名称需为 1～100 个字符')
  }
  if (!protocols.includes(body.protocol)) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '响应协议不受支持')
  }
  if (!body.baseUrl?.trim() || !/^https?:\/\//i.test(body.baseUrl.trim())) {
    throw new MockHttpError(
      422,
      ErrorCode.VALIDATION_ERROR,
      'Base URL 必须是以 http:// 或 https:// 开头的地址',
    )
  }
  if (!body.model?.trim()) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '模型名称不能为空')
  }
  if (!body.defaultParams) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '缺少默认模型参数')
  }
}

function normalizeLLMConfigRecord(
  body: LLMConfigInput,
  existing: MockLLMConfigRecord | null,
  userId: string,
): MockLLMConfigRecord {
  const now = nowIso()
  let hasApiKey = existing?.hasApiKey ?? false
  let apiKeyLast4 = existing?.apiKeyLast4 ?? null

  if (body.apiKey === null) {
    hasApiKey = false
    apiKeyLast4 = null
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
    const normalizedKey = body.apiKey.trim()
    hasApiKey = true
    apiKeyLast4 = normalizedKey.slice(-4)
  }

  return {
    id: existing?.id ?? nextId('llm'),
    userId: userId,
    name: body.name.trim(),
    protocol: body.protocol,
    baseUrl: body.baseUrl.trim().replace(/\/+$/, ''),
    model: body.model.trim(),
    hasApiKey: hasApiKey,
    apiKeyLast4: apiKeyLast4,
    defaultParams: {
      temperature: body.defaultParams.temperature,
      maxTokens: body.defaultParams.maxTokens,
      timeoutSeconds: body.defaultParams.timeoutSeconds,
    },
    maxContextTokens: body.maxContextTokens,
    isDefault: body.isDefault && body.enabled,
    enabled: body.enabled,
    lastTestAt: existing?.lastTestAt ?? null,
    lastTestStatus: existing?.lastTestStatus ?? null,
    lastTestMessage: existing?.lastTestMessage ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }
}

function validateAISettingsInput(body: AISettingsInput, database: MockDatabase): void {
  if (!body.aiName?.trim() || body.aiName.trim().length > 30) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, 'AI 自称需为 1～30 个字符')
  }
  if (!body.userAlias?.trim() || body.userAlias.trim().length > 30) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '对用户的称呼需为 1～30 个字符')
  }
  if (body.extraInstructions.length > 1000) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '补充指令不能超过 1000 个字符')
  }
  if (!database.personaTemplates.some((template) => template.key === body.personaKey)) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '所选性格模板不存在')
  }
}

function buildAssistantPromptSettings(
  database: MockDatabase,
  settings: AISettings,
): { personaName: string; reply: (content: string) => string } {
  const template =
    database.personaTemplates.find((item) => item.key === settings.personaKey) ??
    database.personaTemplates[0]

  return {
    personaName: template?.name ?? '默认模板',
    reply: (content: string) =>
      buildMockReply({
        content,
        aiName: settings.aiName,
        userAlias: settings.userAlias,
        personaKey: settings.personaKey,
        personaName: template?.name ?? '默认模板',
        extraInstructions: settings.extraInstructions,
      }),
  }
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.round(text.length / 2.2))
}

function splitIntoChunks(text: string, size: number): string[] {
  const characters = Array.from(text)
  const chunks: string[] = []
  for (let index = 0; index < characters.length; index += size) {
    chunks.push(characters.slice(index, index + size).join(''))
  }
  return chunks
}

/**
 * Mock 后端在生成开始时创建或重置助手消息快照。
 *
 * 这是服务端内部行为，不是前端可调用的写接口。真实后端会在会话/消息业务中完成同样的事：
 * - 在调用 LLM 前复制当前模型配置和会话人格配置，固定本次生成使用的历史版本；
 * - 生成重试会复用同一条助手消息，因此按 messageId 更新已有快照，不额外新增记录；
 * - 重置 token、结束原因和错误字段，避免上一轮结果残留到下一轮生成。
 */
function upsertMessageSnapshot(
  database: MockDatabase,
  messageId: string,
  config: MockLLMConfigRecord,
  settings: AISettings,
): void {
  const template = database.personaTemplates.find((item) => item.key === settings.personaKey)
  const existingIndex = database.messageSnapshots.findIndex((item) => item.messageId === messageId)
  const existing = existingIndex >= 0 ? database.messageSnapshots[existingIndex] : null
  const now = nowIso()
  const snapshot: MessageSnapshot = {
    id: existing?.id ?? nextId('snapshot'),
    messageId: messageId,
    llmConfigId: config.id,
    llmConfigName: config.name,
    protocol: config.protocol,
    model: config.model,
    modelParams: { ...config.defaultParams },
    personaKey: settings.personaKey,
    personaPrompt: buildMockPersonaPrompt(template),
    aiName: settings.aiName,
    userAlias: settings.userAlias,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    finishReason: null,
    errorCode: null,
    errorMessage: null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }

  if (existingIndex >= 0) {
    database.messageSnapshots[existingIndex] = snapshot
  } else {
    database.messageSnapshots.push(snapshot)
  }
}

/**
 * Mock 后端在生成进入终态时同步快照结果。
 *
 * 正常完成时写入 token 和 finishReason；失败时写入业务错误码与可读信息；
 * 用户停止时写入 finishReason=canceled。这样“查看快照”页与消息状态始终一致。
 */
function finishMessageSnapshot(
  database: MockDatabase,
  messageId: string,
  options: {
    usage?: MessageUsage
    finishReason?: string | null
    errorCode?: number | null
    errorMessage?: string | null
  },
): void {
  const snapshot = database.messageSnapshots.find((item) => item.messageId === messageId)
  if (!snapshot) {
    return
  }

  if (options.usage) {
    snapshot.promptTokens = options.usage.promptTokens
    snapshot.completionTokens = options.usage.completionTokens
    snapshot.totalTokens = options.usage.totalTokens
  }
  if (options.finishReason !== undefined) {
    snapshot.finishReason = options.finishReason
  }
  if (options.errorCode !== undefined) {
    snapshot.errorCode = options.errorCode
  }
  if (options.errorMessage !== undefined) {
    snapshot.errorMessage = options.errorMessage
  }
  snapshot.updatedAt = nowIso()
}

function encodeSseEvent(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

/**
 * 保存流提前结束时的消息与快照状态。
 *
 * 用户停止生成、浏览器断开或上游异常时，HTTP/SSE 流无法再返回完整结果，
 * Mock 后端仍需模拟服务端收尾逻辑：先落消息终态，再同步快照的结束原因或错误信息。
 */
function persistPartialMessage(
  messageId: string,
  content: string,
  status: 'canceled' | 'failed',
): void {
  const database = loadMockDatabase()
  const message = database.messages.find((item) => item.id === messageId)
  if (!message) {
    return
  }

  const canUpdate =
    message.status === 'pending' ||
    message.status === 'streaming' ||
    (status === 'canceled' && message.status === 'canceled')
  if (!canUpdate) {
    return
  }

  message.content = content
  message.status = status
  message.completedAt = nowIso()
  if (status === 'failed') {
    message.metadata = {
      ...message.metadata,
      errorCode: ErrorCode.LLM_UPSTREAM_ERROR,
      errorMessage: 'AI 服务暂时不可用，请稍后重试',
    }
    // 失败结果同样写入快照，用户可以在快照页看到可读错误码和错误信息。
    finishMessageSnapshot(database, messageId, {
      finishReason: null,
      errorCode: ErrorCode.LLM_UPSTREAM_ERROR,
      errorMessage: 'AI 服务暂时不可用，请稍后重试',
    })
  } else {
    finishMessageSnapshot(database, messageId, {
      finishReason: 'canceled',
      errorCode: null,
      errorMessage: null,
    })
  }
  saveMockDatabase(database)
}

/**
 * 将模拟回复包装成 text/event-stream。
 * 事件顺序必须与 docs/前端接口接入契约.md 保持一致，前端 stream.ts 才能复用真实接口逻辑。
 */
function buildMessageStreamResponse(
  userMessage: Message,
  assistantMessage: Message,
  replyText: string,
  requestId: string,
  signal?: AbortSignal,
): Response {
  let aborted = false
  let closed = false
  let accumulated = ''
  let abortListener: (() => void) | null = null

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const close = () => {
        if (closed) {
          return
        }
        closed = true
        try {
          controller.close()
        } catch {
          // The consumer may already have canceled the stream.
        }
      }

      const send = (event: string, data: unknown) => {
        if (closed || aborted) {
          return
        }
        try {
          controller.enqueue(encodeSseEvent(event, data))
        } catch {
          closed = true
        }
      }

      abortListener = () => {
        aborted = true
        persistPartialMessage(assistantMessage.id, accumulated, 'canceled')
        close()
      }
      signal?.addEventListener('abort', abortListener, { once: true })

      void (async () => {
        try {
          if (signal?.aborted) {
            abortListener?.()
            return
          }

          send('message.started', {
            userMessage: userMessage,
            assistantMessage: assistantMessage,
          })
          await sleep(120)

          const chunks = splitIntoChunks(replyText, 6)
          let emittedChunks = 0
          for (const chunk of chunks) {
            if (aborted || signal?.aborted || cancelledMessageIds.has(assistantMessage.id)) {
              break
            }

            accumulated += chunk
            send('message.delta', {
              messageId: assistantMessage.id,
              delta: chunk,
            })
            emittedChunks += 1

            if (userMessage.content.includes('模拟失败') && emittedChunks === 5) {
              throw new Error('Simulated upstream failure')
            }
            await sleep(22)
          }

          if (aborted || signal?.aborted || cancelledMessageIds.has(assistantMessage.id)) {
            persistPartialMessage(assistantMessage.id, accumulated, 'canceled')
            return
          }

          const database = loadMockDatabase()
          const latestMessage = database.messages.find((item) => item.id === assistantMessage.id)
          if (!latestMessage) {
            throw new Error('Mock assistant message disappeared')
          }
          if (latestMessage.status === 'canceled') {
            latestMessage.content = accumulated
            // 取消接口可能已经先修改了消息状态；这里再兜底补全快照，保证幂等。
            finishMessageSnapshot(database, assistantMessage.id, {
              finishReason: 'canceled',
              errorCode: null,
              errorMessage: null,
            })
            saveMockDatabase(database)
            return
          }

          const completionTokens = estimateTokens(replyText)
          const promptTokens = Math.max(
            32,
            estimateTokens(`${userMessage.content}${JSON.stringify(latestMessage.metadata)}`),
          )
          const usage: MessageUsage = {
            promptTokens: promptTokens,
            completionTokens: completionTokens,
            totalTokens: promptTokens + completionTokens,
          }

          latestMessage.content = accumulated
          latestMessage.status = 'completed'
          latestMessage.completedAt = nowIso()
          latestMessage.metadata = {
            ...latestMessage.metadata,
            usage,
            finishReason: 'stop',
          }
          // 先补全快照再保存并发送 completed 事件，前端收到完成事件后立即查看也不会读到空 token。
          finishMessageSnapshot(database, assistantMessage.id, {
            usage,
            finishReason: 'stop',
            errorCode: null,
            errorMessage: null,
          })
          saveMockDatabase(database)
          cancelledMessageIds.delete(assistantMessage.id)

          send('message.usage', {
            messageId: assistantMessage.id,
            ...usage,
          })
          send('message.completed', { message: latestMessage })
        } catch {
          if (!aborted && !signal?.aborted) {
            persistPartialMessage(assistantMessage.id, accumulated, 'failed')
            send('message.failed', {
              code: ErrorCode.LLM_UPSTREAM_ERROR,
              message: 'AI 服务暂时不可用，请稍后重试',
              data: null,
            })
          }
        } finally {
          if (abortListener) {
            signal?.removeEventListener('abort', abortListener)
          }
          close()
        }
      })()
    },
    cancel() {
      aborted = true
      persistPartialMessage(assistantMessage.id, accumulated, 'canceled')
      if (abortListener) {
        signal?.removeEventListener('abort', abortListener)
      }
      closed = true
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Request-ID': requestId,
    },
  })
}

function prepareMessageStream(
  database: MockDatabase,
  conversation: MockConversationRecord,
  user: MockUserRecord,
  userMessage: Message,
  assistantMessage: Message,
  bodyContent: string,
  requestId: string,
  signal?: AbortSignal,
): Response {
  const config = database.llmConfigs.find(
    (item) => item.id === conversation.llmConfigId && item.userId === user.id,
  )
  if (!config || !config.enabled) {
    throw new MockHttpError(
      422,
      ErrorCode.LLM_CONFIG_INVALID,
      '当前会话没有可用的 LLM 配置，请先完成模型配置',
    )
  }

  const settings = getAISettingsForConversation(database, conversation.id)
  const template = database.personaTemplates.find((item) => item.key === settings.personaKey)
  const replyText = buildAssistantPromptSettings(database, settings).reply(bodyContent)
  const now = nowIso()

  assistantMessage.metadata = {
    ...assistantMessage.metadata,
    model: config.model,
    llmConfigName: config.name,
    personaKey: settings.personaKey,
    personaVersion: template?.version ?? settings.personaVersion,
    aiSettingsSnapshot: { ...settings },
  }
  // 模拟后端在真正调用模型前固化本轮配置：之后用户修改 LLM 或 AI 设置，不会回写这条快照。
  upsertMessageSnapshot(database, assistantMessage.id, config, settings)
  assistantMessage.completedAt = null
  conversation.lastMessageAt = now
  conversation.updatedAt = now
  saveMockDatabase(database)

  return buildMessageStreamResponse(userMessage, assistantMessage, replyText, requestId, signal)
}

/** 登录、注册、退出等认证接口的 Mock 实现。 */
async function handleAuthRoute(
  segments: string[],
  method: string,
  init: RequestInit | undefined,
  database: MockDatabase,
  requestId: string,
): Promise<Response | null> {
  if (segments[0] !== 'auth' || segments.length !== 2) {
    return null
  }

  if (segments[1] === 'register' && method === 'POST') {
    const body = parseBody<{
      username?: string
      phone?: string
      password?: string
      displayName?: string
    }>(init)
    const username = body.username?.trim() || null
    const phone = normalizePhone(body.phone)
    const password = body.password?.trim() ?? ''

    if (!username && !phone) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '用户名和手机号至少填写一个')
    }
    if (username && username.length > 50) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '用户名不能超过 50 个字符')
    }
    if (password.length < 8) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '密码至少需要 8 个字符')
    }
    if (
      username &&
      database.users.some((user) => user.username?.toLowerCase() === username.toLowerCase())
    ) {
      throw new MockHttpError(409, ErrorCode.RESOURCE_ALREADY_EXISTS, '该用户名已被占用')
    }
    if (phone && database.users.some((user) => user.phone === phone)) {
      throw new MockHttpError(409, ErrorCode.RESOURCE_ALREADY_EXISTS, '该手机号已被占用')
    }

    const user: MockUserRecord = {
      id: nextId('user'),
      username,
      phone,
      displayName: body.displayName?.trim() || username || phone || '新用户',
      avatarUrl: null,
      status: 'active',
      createdAt: nowIso(),
      password,
    }
    database.users.push(user)
    saveMockDatabase(database)
    return successResponse(toPublicUser(user), requestId, 201)
  }

  if (segments[1] === 'login' && method === 'POST') {
    const body = parseBody<{ username?: string; password?: string }>(init)
    const loginName = body.username?.trim() ?? ''
    const password = body.password ?? ''
    if (!loginName || !password) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '请输入用户名/手机号和密码')
    }

    const user = findUserByUsernameOrPhone(database, loginName)
    if (!user || user.password !== password) {
      throw new MockHttpError(401, ErrorCode.AUTH_INVALID_CREDENTIALS, '用户名、手机号或密码错误')
    }
    if (user.status !== 'active') {
      throw new MockHttpError(403, ErrorCode.ACCOUNT_DISABLED, '账号当前不可用')
    }

    return successResponse(issueSession(database, user), requestId)
  }

  if (segments[1] === 'logout' && method === 'POST') {
    const user = requireAuth(database, init)
    // 单会话退出：删除该用户唯一的 user_token，原 JWT 随即失效。
    database.userTokens = database.userTokens.filter((item) => item.userId !== user.id)
    saveMockDatabase(database)
    return successResponse(null, requestId)
  }

  if (segments[1] === 'me' && method === 'GET') {
    const user = requireAuth(database, init)
    return successResponse(toPublicUser(user), requestId)
  }

  return null
}

/** 模型连接配置的 Mock CRUD、默认切换和连接测试。 */
async function handleLLMConfigRoute(
  segments: string[],
  method: string,
  init: RequestInit | undefined,
  database: MockDatabase,
  requestId: string,
): Promise<Response | null> {
  if (segments[0] !== 'llm-configs') {
    return null
  }

  const user = requireAuth(database, init)

  if (segments.length === 1 && method === 'GET') {
    const items = database.llmConfigs
      .filter((item) => item.userId === user.id)
      .map(toPublicLLMConfig)
    return successResponse({ items, nextCursor: null }, requestId)
  }

  if (segments.length === 1 && method === 'POST') {
    const body = parseBody<LLMConfigInput>(init)
    validateLLMConfigInput(body)
    const record = normalizeLLMConfigRecord(body, null, user.id)
    if (record.isDefault) {
      for (const item of database.llmConfigs) {
        if (item.userId === user.id) {
          item.isDefault = false
        }
      }
    }
    database.llmConfigs.push(record)
    saveMockDatabase(database)
    return successResponse(toPublicLLMConfig(record), requestId, 201)
  }

  if (segments.length === 2 && (method === 'PATCH' || method === 'DELETE')) {
    const id = decodeURIComponent(segments[1])
    const index = database.llmConfigs.findIndex((item) => item.id === id && item.userId === user.id)
    if (index < 0) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, 'LLM 配置不存在')
    }

    if (method === 'DELETE') {
      const referenced = database.conversations.some((item) => item.llmConfigId === id)
      if (referenced) {
        throw new MockHttpError(
          409,
          ErrorCode.RESOURCE_IN_USE,
          '该配置正在被会话引用，请先停用或切换会话模型',
        )
      }
      database.llmConfigs.splice(index, 1)
      saveMockDatabase(database)
      return successResponse(null, requestId)
    }

    const body = parseBody<LLMConfigInput>(init)
    validateLLMConfigInput(body)
    const existing = database.llmConfigs[index]
    const updated = normalizeLLMConfigRecord(body, existing, user.id)
    if (updated.isDefault) {
      for (const item of database.llmConfigs) {
        if (item.userId === user.id && item.id !== id) {
          item.isDefault = false
        }
      }
    }
    database.llmConfigs[index] = updated
    saveMockDatabase(database)
    return successResponse(toPublicLLMConfig(updated), requestId)
  }

  if (segments.length === 3 && segments[2] === 'test' && method === 'POST') {
    const id = decodeURIComponent(segments[1])
    const config = database.llmConfigs.find((item) => item.id === id && item.userId === user.id)
    if (!config) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, 'LLM 配置不存在')
    }

    await sleep(520)
    const failed = /invalid|fail/i.test(config.baseUrl) || /invalid|fail/i.test(config.model)
    config.lastTestAt = nowIso()
    config.lastTestStatus = failed ? 'failed' : 'success'
    config.lastTestMessage = failed
      ? '无法连接到模型服务，请检查 Base URL、密钥和模型名称'
      : '连接成功，模型响应正常'
    config.updatedAt = nowIso()
    saveMockDatabase(database)
    if (failed) {
      throw new MockHttpError(
        502,
        ErrorCode.LLM_UPSTREAM_ERROR,
        '连接测试失败：无法访问模型服务，请检查地址、密钥和模型名称',
      )
    }

    const result: LLMConfigTestResult = {
      success: true,
      message: config.lastTestMessage,
      latencyMs: 520,
    }
    return successResponse(result, requestId)
  }

  return null
}

/** 会话列表、创建、修改、删除的 Mock 实现。 */
async function handleConversationRoute(
  segments: string[],
  method: string,
  init: RequestInit | undefined,
  database: MockDatabase,
  requestId: string,
): Promise<Response | null> {
  if (segments[0] !== 'conversations') {
    return null
  }

  const user = requireAuth(database, init)

  if (segments.length === 1) {
    if (method === 'GET') {
      const items = database.conversations
        .filter((item) => item.userId === user.id)
        .sort(
          (left, right) =>
            new Date(right.lastMessageAt).getTime() - new Date(left.lastMessageAt).getTime(),
        )
        .map((item) => serializeConversation(item, database))
      return successResponse({ items, nextCursor: null }, requestId)
    }

    if (method === 'POST') {
      const body = parseBody<{ llmConfigId?: string | null }>(init)
      let selectedConfig: MockLLMConfigRecord | undefined
      if (body.llmConfigId) {
        selectedConfig = database.llmConfigs.find(
          (item) => item.id === body.llmConfigId && item.userId === user.id && item.enabled,
        )
        if (!selectedConfig) {
          throw new MockHttpError(422, ErrorCode.LLM_CONFIG_INVALID, '所选 LLM 配置不可用')
        }
      } else {
        selectedConfig =
          database.llmConfigs.find(
            (item) => item.userId === user.id && item.isDefault && item.enabled,
          ) ?? database.llmConfigs.find((item) => item.userId === user.id && item.enabled)
      }

      const now = nowIso()
      const conversation: MockConversationRecord = {
        id: nextId('conv'),
        userId: user.id,
        title: '新会话',
        llmConfigId: selectedConfig?.id ?? null,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      }
      database.conversations.push(conversation)
      database.aiSettings.push(createDefaultAISettings(conversation.id, database))
      saveMockDatabase(database)
      return successResponse(serializeConversation(conversation, database), requestId, 201)
    }
  }

  if (segments.length === 2 && method === 'PATCH') {
    const conversation = getConversationForUser(database, user, decodeURIComponent(segments[1]))
    const body = parseBody<{ title?: string; llmConfigId?: string | null }>(init)

    if (body.title !== undefined) {
      const title = body.title.trim()
      if (!title || title.length > 100) {
        throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '会话标题需为 1～100 个字符')
      }
      conversation.title = title
    }

    if (body.llmConfigId !== undefined) {
      if (body.llmConfigId === null) {
        conversation.llmConfigId = null
      } else {
        const config = database.llmConfigs.find(
          (item) => item.id === body.llmConfigId && item.userId === user.id && item.enabled,
        )
        if (!config) {
          throw new MockHttpError(422, ErrorCode.LLM_CONFIG_INVALID, '所选 LLM 配置不可用')
        }
        conversation.llmConfigId = config.id
      }
    }

    conversation.updatedAt = nowIso()
    saveMockDatabase(database)
    return successResponse(serializeConversation(conversation, database), requestId)
  }

  if (segments.length === 2 && method === 'DELETE') {
    const id = decodeURIComponent(segments[1])
    const conversation = getConversationForUser(database, user, id)
    const messageIds = new Set(
      database.messages
        .filter((item) => item.conversationId === conversation.id)
        .map((item) => item.id),
    )
    // message_snapshots 按设计不冗余 conversation_id，因此要先通过本会话消息收集 messageId，
    // 再删除这些消息对应的快照，模拟数据库 message_id -> messages.id 的 ON DELETE CASCADE。
    database.messageSnapshots = database.messageSnapshots.filter(
      (item) => !messageIds.has(item.messageId),
    )
    database.messages = database.messages.filter((item) => item.conversationId !== id)
    database.aiSettings = database.aiSettings.filter((item) => item.conversationId !== id)
    database.conversations = database.conversations.filter((item) => item.id !== conversation.id)
    saveMockDatabase(database)
    return successResponse(null, requestId)
  }

  return null
}

/** 会话级 AI 人格设置的读取、保存和恢复默认。 */
async function handleAISettingsRoute(
  segments: string[],
  method: string,
  init: RequestInit | undefined,
  database: MockDatabase,
  requestId: string,
): Promise<Response | null> {
  if (
    segments[0] !== 'conversations' ||
    segments[2] !== 'ai-settings' ||
    segments.length < 3 ||
    segments.length > 4
  ) {
    return null
  }

  const user = requireAuth(database, init)
  const conversation = getConversationForUser(database, user, decodeURIComponent(segments[1]))
  const settings = getAISettingsForConversation(database, conversation.id)

  if (segments.length === 3 && method === 'GET') {
    return successResponse(settings, requestId)
  }

  if (segments.length === 3 && method === 'PATCH') {
    const body = parseBody<AISettingsInput>(init)
    validateAISettingsInput(body, database)
    const template = database.personaTemplates.find((item) => item.key === body.personaKey)
    settings.aiName = body.aiName.trim()
    settings.userAlias = body.userAlias.trim()
    settings.personaKey = body.personaKey
    settings.personaVersion = template?.version ?? settings.personaVersion
    settings.extraInstructions = body.extraInstructions.trim()
    settings.updatedAt = nowIso()
    saveMockDatabase(database)
    return successResponse(settings, requestId)
  }

  if (segments.length === 4 && segments[3] === 'reset' && method === 'POST') {
    const defaults = createDefaultAISettings(conversation.id, database)
    settings.aiName = defaults.aiName
    settings.userAlias = defaults.userAlias
    settings.personaKey = defaults.personaKey
    settings.personaVersion = defaults.personaVersion
    settings.extraInstructions = ''
    settings.updatedAt = nowIso()
    saveMockDatabase(database)
    return successResponse(settings, requestId)
  }

  return null
}

/**
 * 查询当前用户的快照列表（只读）。
 *
 * message_snapshots 表本身不保存 conversationId 和会话标题，因此 Mock 服务像真实后端一样：
 * 1. 先通过 snapshot.messageId 找到助手消息；
 * 2. 再通过 message.conversationId 找到会话，并校验 userId 是否属于当前登录用户；
 * 3. 组合出列表项需要的 conversationId、conversationTitle、messagePreview 和 messageStatus；
 * 4. 按快照创建时间倒序分页返回。
 *
 * 该接口只读，不接受任何写操作；快照仍由生成流程在 Mock 后端内部自动维护。
 */
async function handleSnapshotListRoute(
  segments: string[],
  method: string,
  init: RequestInit | undefined,
  url: URL,
  database: MockDatabase,
  requestId: string,
): Promise<Response | null> {
  if (segments[0] !== 'message-snapshots' || segments.length !== 1 || method !== 'GET') {
    return null
  }

  const user = requireAuth(database, init)
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 20, 1), 100)
  const cursorValue = Number(url.searchParams.get('cursor'))
  const start = Number.isFinite(cursorValue) && cursorValue >= 0 ? cursorValue : 0

  const rows: MessageSnapshotListItem[] = []
  for (const snapshot of database.messageSnapshots) {
    const message = database.messages.find(
      (item) => item.id === snapshot.messageId && item.role === 'assistant',
    )
    if (!message) {
      continue
    }

    // 只能返回当前用户自己会话下的快照，避免列表接口形成跨用户数据泄露。
    const conversation = database.conversations.find(
      (item) => item.id === message.conversationId && item.userId === user.id,
    )
    if (!conversation) {
      continue
    }

    const normalizedContent = message.content.replace(/\s+/g, ' ').trim()
    const messagePreview =
      normalizedContent ||
      (message.status === 'pending' || message.status === 'streaming'
        ? '正在生成回复…'
        : '暂无正文内容')

    rows.push({
      ...snapshot,
      conversationId: conversation.id,
      conversationTitle: conversation.title || '未命名会话',
      messagePreview: messagePreview.slice(0, 140),
      messageStatus: message.status,
    })
  }

  rows.sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  )
  const items = rows.slice(start, start + limit)
  const nextCursor = start + limit < rows.length ? String(start + limit) : null
  return successResponse({ items: items, nextCursor: nextCursor }, requestId)
}

/** 消息历史、发送、停止和重试；发送与重试返回 SSE 流。 */
async function handleMessageRoutes(
  segments: string[],
  method: string,
  init: RequestInit | undefined,
  url: URL,
  database: MockDatabase,
  requestId: string,
  signal: AbortSignal | null | undefined,
): Promise<Response | null> {
  if (segments[0] !== 'conversations' || segments[2] !== 'messages') {
    return null
  }

  const user = requireAuth(database, init)
  const conversation = getConversationForUser(database, user, decodeURIComponent(segments[1]))

  /**
   * 查看单条助手消息的快照。
   *
   * 这是只读 GET 接口，快照完全由 Mock 后端在生成过程中维护：
   * 1. requireAuth 和 getConversationForUser 已经确认当前用户拥有该会话；
   * 2. 再确认 messageId 属于当前会话且角色为 assistant，防止跨会话或读取用户消息；
   * 3. 最后按 messageId 查唯一快照，不存在时返回统一 404，而不是返回空对象。
   */
  if (segments.length === 5 && method === 'GET' && segments[4] === 'snapshot') {
    const messageId = decodeURIComponent(segments[3])
    const message = database.messages.find(
      (item) =>
        item.id === messageId &&
        item.conversationId === conversation.id &&
        item.role === 'assistant',
    )
    if (!message) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '助手消息不存在')
    }
    const snapshot = database.messageSnapshots.find((item) => item.messageId === message.id)
    if (!snapshot) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '该消息暂无快照记录')
    }
    return successResponse(snapshot, requestId)
  }

  if (segments.length === 3 && method === 'GET') {
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 100)
    const cursor = Number(url.searchParams.get('cursor'))
    const allMessages = database.messages
      .filter((item) => item.conversationId === conversation.id)
      .sort((left, right) => left.seq - right.seq)
    const eligibleMessages =
      Number.isFinite(cursor) && cursor > 0
        ? allMessages.filter((item) => item.seq < cursor)
        : allMessages
    const items = eligibleMessages.slice(-limit)
    const hasMore = eligibleMessages.length > items.length
    const nextCursor = hasMore && items.length > 0 ? String(items[0].seq) : null
    return successResponse({ items, nextCursor: nextCursor }, requestId)
  }

  if (segments.length === 3 && method === 'POST') {
    const body = parseBody<{ content?: string; clientMessageId?: string }>(init)
    const content = body.content?.trim() ?? ''
    if (!content) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '消息内容不能为空')
    }
    if (content.length > 20_000) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '单条消息不能超过 20,000 个字符')
    }
    if (!body.clientMessageId) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '缺少客户端消息 ID')
    }
    if (
      database.messages.some(
        (item) =>
          item.conversationId === conversation.id && item.clientMessageId === body.clientMessageId,
      )
    ) {
      throw new MockHttpError(409, ErrorCode.IDEMPOTENCY_CONFLICT, '该消息已经发送，请勿重复提交')
    }
    if (!conversation.llmConfigId) {
      throw new MockHttpError(
        422,
        ErrorCode.LLM_CONFIG_INVALID,
        '当前会话还没有可用的 LLM 配置，请先完成模型配置',
      )
    }

    const config = database.llmConfigs.find(
      (item) => item.id === conversation.llmConfigId && item.userId === user.id && item.enabled,
    )
    if (!config) {
      throw new MockHttpError(
        422,
        ErrorCode.LLM_CONFIG_INVALID,
        '当前会话没有可用的 LLM 配置，请先完成模型配置',
      )
    }

    const lastSeq = database.messages
      .filter((item) => item.conversationId === conversation.id)
      .reduce((max, item) => Math.max(max, item.seq), 0)
    const now = nowIso()
    const userMessage: Message = {
      id: nextId('msg'),
      conversationId: conversation.id,
      seq: lastSeq + 1,
      role: 'user',
      content,
      status: 'completed',
      replyToId: null,
      clientMessageId: body.clientMessageId,
      metadata: {},
      createdAt: now,
      completedAt: now,
    }
    const assistantMessage: Message = {
      id: nextId('msg'),
      conversationId: conversation.id,
      seq: lastSeq + 2,
      role: 'assistant',
      content: '',
      status: 'streaming',
      replyToId: userMessage.id,
      clientMessageId: null,
      metadata: {},
      createdAt: now,
      completedAt: null,
    }

    if (!conversation.title || conversation.title === '新会话') {
      const normalizedTitle = content.replace(/\s+/g, ' ')
      conversation.title =
        normalizedTitle.length > 30 ? `${normalizedTitle.slice(0, 29)}…` : normalizedTitle
    }
    conversation.lastMessageAt = now
    conversation.updatedAt = now
    database.messages.push(userMessage, assistantMessage)
    cancelledMessageIds.delete(assistantMessage.id)
    saveMockDatabase(database)

    return prepareMessageStream(
      database,
      conversation,
      user,
      userMessage,
      assistantMessage,
      content,
      requestId,
      signal ?? undefined,
    )
  }

  if (segments.length === 5 && method === 'POST' && segments[4] === 'cancel') {
    const message = database.messages.find(
      (item) =>
        item.id === decodeURIComponent(segments[3]) &&
        item.conversationId === conversation.id &&
        item.role === 'assistant',
    )
    if (!message) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '消息不存在')
    }
    cancelledMessageIds.add(message.id)
    if (message.status === 'pending' || message.status === 'streaming') {
      message.status = 'canceled'
      message.completedAt = nowIso()
      // 用户主动停止也是生成终态：同步 finishReason，保证消息列表和快照页展示一致。
      finishMessageSnapshot(database, message.id, {
        finishReason: 'canceled',
        errorCode: null,
        errorMessage: null,
      })
      saveMockDatabase(database)
    }
    return successResponse(message, requestId)
  }

  if (segments.length === 5 && method === 'POST' && segments[4] === 'retry') {
    const message = database.messages.find(
      (item) =>
        item.id === decodeURIComponent(segments[3]) &&
        item.conversationId === conversation.id &&
        item.role === 'assistant',
    )
    if (!message) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '消息不存在')
    }
    if (!['failed', 'canceled', 'interrupted'].includes(message.status)) {
      throw new MockHttpError(409, ErrorCode.OPERATION_NOT_ALLOWED, '当前消息状态不支持重试')
    }

    const userMessage = database.messages.find(
      (item) => item.id === message.replyToId && item.role === 'user',
    )
    if (!userMessage) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '原用户消息不存在')
    }

    message.content = ''
    message.status = 'streaming'
    message.completedAt = null
    message.metadata = {
      ...message.metadata,
      errorCode: null,
      errorMessage: null,
      finishReason: null,
    }
    cancelledMessageIds.delete(message.id)
    saveMockDatabase(database)

    return prepareMessageStream(
      database,
      conversation,
      user,
      userMessage,
      message,
      userMessage.content,
      requestId,
      signal ?? undefined,
    )
  }

  return null
}

async function routeRequest(
  path: string,
  url: URL,
  method: string,
  init: RequestInit | undefined,
  database: MockDatabase,
  requestId: string,
): Promise<Response> {
  const segments = path.split('/').filter(Boolean)

  if (segments[0] === 'user' && segments.length === 1 && method === 'PATCH') {
    const user = requireAuth(database, init)
    const body = parseBody<{ displayName?: string }>(init)
    const displayName = body.displayName?.trim() ?? ''
    if (!displayName || displayName.length > 50) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '展示名称需为 1～50 个字符')
    }
    user.displayName = displayName
    saveMockDatabase(database)
    return successResponse(toPublicUser(user), requestId)
  }

  if (segments[0] === 'persona-templates' && segments.length === 1 && method === 'GET') {
    requireAuth(database, init)
    return successResponse({ items: database.personaTemplates, nextCursor: null }, requestId)
  }

  const authResponse = await handleAuthRoute(segments, method, init, database, requestId)
  if (authResponse) {
    return authResponse
  }

  const llmResponse = await handleLLMConfigRoute(segments, method, init, database, requestId)
  if (llmResponse) {
    return llmResponse
  }

  const conversationResponse = await handleConversationRoute(
    segments,
    method,
    init,
    database,
    requestId,
  )
  if (conversationResponse) {
    return conversationResponse
  }

  const aiSettingsResponse = await handleAISettingsRoute(
    segments,
    method,
    init,
    database,
    requestId,
  )
  if (aiSettingsResponse) {
    return aiSettingsResponse
  }

  const snapshotListResponse = await handleSnapshotListRoute(
    segments,
    method,
    init,
    url,
    database,
    requestId,
  )
  if (snapshotListResponse) {
    return snapshotListResponse
  }

  const messageResponse = await handleMessageRoutes(
    segments,
    method,
    init,
    url,
    database,
    requestId,
    init?.signal,
  )
  if (messageResponse) {
    return messageResponse
  }

  throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '请求的资源不存在')
}

/** fetch 兼容入口，所有 Mock API 请求都会经过这里并统一转换成标准响应。 */
export async function mockFetch(input: string, init?: RequestInit): Promise<Response> {
  ensureMockDatabase()
  const requestId = getRequestId(init)
  const path = getApiPath(input)
  const url = new URL(input, window.location.origin)
  const method = (init?.method ?? 'GET').toUpperCase()

  try {
    const database = loadMockDatabase()
    return await routeRequest(path, url, method, init, database, requestId)
  } catch (error) {
    if (error instanceof MockHttpError) {
      return errorResponse(error.statusCode, error.code, error.message, error.data, requestId)
    }

    console.error('[mock] unexpected error', error)
    return errorResponse(500, ErrorCode.INTERNAL_ERROR, '服务器内部错误', null, requestId)
  }
}
