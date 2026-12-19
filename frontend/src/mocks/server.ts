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
import type {
  MockConversationRecord,
  MockDatabase,
  MockLLMConfigRecord,
  MockUserRecord,
  MockUserTokenRecord,
} from './types'

const SESSION_KEY = 'sprig_ai_mock_refresh_v1'
const ACCESS_TOKEN_PREFIX = 'mock-access.'
const REFRESH_TOKEN_PREFIX = 'mock-refresh.'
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
    display_name: user.display_name,
    avatar_url: user.avatar_url,
    status: user.status,
    created_at: user.created_at,
  }
}

function toPublicLLMConfig(config: MockLLMConfigRecord): LLMConfig {
  return {
    id: config.id,
    name: config.name,
    protocol: config.protocol,
    base_url: config.base_url,
    model: config.model,
    has_api_key: config.has_api_key,
    api_key_last4: config.api_key_last4,
    default_params: config.default_params,
    max_context_tokens: config.max_context_tokens,
    is_default: config.is_default,
    enabled: config.enabled,
    last_test_at: config.last_test_at,
    last_test_status: config.last_test_status,
    last_test_message: config.last_test_message,
    created_at: config.created_at,
    updated_at: config.updated_at,
  }
}

function serializeConversation(
  conversation: MockConversationRecord,
  database: MockDatabase,
): Conversation {
  const config = database.llm_configs.find((item) => item.id === conversation.llm_config_id)
  const latestMessage = [...database.messages]
    .filter((message) => message.conversation_id === conversation.id)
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
    llm_config_id: conversation.llm_config_id,
    llm_config_name: config?.name ?? null,
    last_message_preview: preview,
    last_message_at: conversation.last_message_at,
    created_at: conversation.created_at,
    updated_at: conversation.updated_at,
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

function findUserByIdentifier(
  database: MockDatabase,
  identifier: string,
): MockUserRecord | undefined {
  const normalized = identifier.trim()
  const normalizedPhone = normalizePhone(normalized)
  return database.users.find(
    (user) =>
      user.username?.toLowerCase() === normalized.toLowerCase() ||
      (normalizedPhone !== null && user.phone === normalizedPhone),
  )
}

function requireAuth(
  database: MockDatabase,
  init?: RequestInit,
): { user: MockUserRecord; token: MockUserTokenRecord } {
  const accessToken = getBearerToken(init)
  if (!accessToken?.startsWith(ACCESS_TOKEN_PREFIX)) {
    throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_INVALID, '登录状态无效，请重新登录')
  }

  const tokenId = accessToken.slice(ACCESS_TOKEN_PREFIX.length)
  const token = database.user_tokens.find((item) => item.id === tokenId)
  if (!token) {
    throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_INVALID, '登录状态无效，请重新登录')
  }
  if (token.revoked_at) {
    throw new MockHttpError(401, ErrorCode.AUTH_SESSION_REVOKED, '登录状态已失效，请重新登录')
  }
  if (new Date(token.refresh_expires_at).getTime() <= Date.now()) {
    throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_EXPIRED, '登录状态已过期，请重新登录')
  }

  const user = database.users.find((item) => item.id === token.user_id)
  if (!user || user.status !== 'active') {
    throw new MockHttpError(403, ErrorCode.ACCOUNT_DISABLED, '账号当前不可用')
  }
  return { user, token }
}

/** 创建一个模拟登录会话，并把 refresh token 记录到 sessionStorage，模拟 HttpOnly Cookie。 */
function buildAuthSession(
  database: MockDatabase,
  user: MockUserRecord,
  token: MockUserTokenRecord,
): AuthSession {
  window.sessionStorage.setItem(SESSION_KEY, `${REFRESH_TOKEN_PREFIX}${token.id}`)
  saveMockDatabase(database)
  return {
    access_token: `${ACCESS_TOKEN_PREFIX}${token.id}`,
    token_type: 'Bearer',
    expires_in: 1800,
    user: toPublicUser(user),
  }
}

function issueSession(database: MockDatabase, user: MockUserRecord): AuthSession {
  const now = Date.now()
  const token: MockUserTokenRecord = {
    id: nextId('token'),
    user_id: user.id,
    refresh_jti: nextId('jti'),
    issued_at: new Date(now).toISOString(),
    refresh_expires_at: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
    revoked_at: null,
    revoke_reason: null,
  }
  database.user_tokens.push(token)
  return buildAuthSession(database, user, token)
}

function getRefreshToken(): string | null {
  return window.sessionStorage.getItem(SESSION_KEY)
}

function getConversationForUser(
  database: MockDatabase,
  user: MockUserRecord,
  conversationId: string,
): MockConversationRecord {
  const conversation = database.conversations.find(
    (item) => item.id === conversationId && item.user_id === user.id,
  )
  if (!conversation) {
    throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '会话不存在')
  }
  return conversation
}

function getAISettingsForConversation(database: MockDatabase, conversationId: string): AISettings {
  const settings = database.ai_settings.find((item) => item.conversation_id === conversationId)
  if (!settings) {
    throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, 'AI 设置不存在')
  }
  return settings
}

function validateLLMConfigInput(body: LLMConfigInput): void {
  const protocols = [
    'openai_chat_completions',
    'openai_responses',
    'anthropic_messages',
    'gemini_generate_content',
  ]
  if (!body.name?.trim() || body.name.trim().length > 100) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '配置名称需为 1～100 个字符')
  }
  if (!protocols.includes(body.protocol)) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '响应协议不受支持')
  }
  if (!body.base_url?.trim() || !/^https?:\/\//i.test(body.base_url.trim())) {
    throw new MockHttpError(
      422,
      ErrorCode.VALIDATION_ERROR,
      'Base URL 必须是以 http:// 或 https:// 开头的地址',
    )
  }
  if (!body.model?.trim()) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '模型名称不能为空')
  }
  if (!body.default_params) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '缺少默认模型参数')
  }
}

function normalizeLLMConfigRecord(
  body: LLMConfigInput,
  existing: MockLLMConfigRecord | null,
  userId: string,
): MockLLMConfigRecord {
  const now = nowIso()
  let hasApiKey = existing?.has_api_key ?? false
  let apiKeyLast4 = existing?.api_key_last4 ?? null

  if (body.api_key === null) {
    hasApiKey = false
    apiKeyLast4 = null
  } else if (typeof body.api_key === 'string' && body.api_key.trim()) {
    const normalizedKey = body.api_key.trim()
    hasApiKey = true
    apiKeyLast4 = normalizedKey.slice(-4)
  }

  return {
    id: existing?.id ?? nextId('llm'),
    user_id: userId,
    name: body.name.trim(),
    protocol: body.protocol,
    base_url: body.base_url.trim().replace(/\/+$/, ''),
    model: body.model.trim(),
    has_api_key: hasApiKey,
    api_key_last4: apiKeyLast4,
    default_params: {
      temperature: body.default_params.temperature,
      max_tokens: body.default_params.max_tokens,
      timeout_seconds: body.default_params.timeout_seconds,
    },
    max_context_tokens: body.max_context_tokens,
    is_default: body.is_default && body.enabled,
    enabled: body.enabled,
    last_test_at: existing?.last_test_at ?? null,
    last_test_status: existing?.last_test_status ?? null,
    last_test_message: existing?.last_test_message ?? null,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }
}

function validateAISettingsInput(body: AISettingsInput, database: MockDatabase): void {
  if (!body.ai_name?.trim() || body.ai_name.trim().length > 30) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, 'AI 自称需为 1～30 个字符')
  }
  if (!body.user_alias?.trim() || body.user_alias.trim().length > 30) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '对用户的称呼需为 1～30 个字符')
  }
  if (body.extra_instructions.length > 1000) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '补充指令不能超过 1000 个字符')
  }
  if (!database.persona_templates.some((template) => template.key === body.persona_key)) {
    throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '所选性格模板不存在')
  }
}

function buildAssistantPromptSettings(
  database: MockDatabase,
  settings: AISettings,
): { personaName: string; reply: (content: string) => string } {
  const template =
    database.persona_templates.find((item) => item.key === settings.persona_key) ??
    database.persona_templates[0]

  return {
    personaName: template?.name ?? '默认模板',
    reply: (content: string) =>
      buildMockReply({
        content,
        aiName: settings.ai_name,
        userAlias: settings.user_alias,
        personaKey: settings.persona_key,
        personaName: template?.name ?? '默认模板',
        extraInstructions: settings.extra_instructions,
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

function encodeSseEvent(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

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
  message.completed_at = nowIso()
  if (status === 'failed') {
    message.metadata = {
      ...message.metadata,
      error_code: ErrorCode.LLM_UPSTREAM_ERROR,
      error_message: 'AI 服务暂时不可用，请稍后重试',
    }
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
            user_message: userMessage,
            assistant_message: assistantMessage,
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
              message_id: assistantMessage.id,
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
            saveMockDatabase(database)
            return
          }

          const completionTokens = estimateTokens(replyText)
          const promptTokens = Math.max(
            32,
            estimateTokens(`${userMessage.content}${JSON.stringify(latestMessage.metadata)}`),
          )
          const usage: MessageUsage = {
            prompt_tokens: promptTokens,
            completion_tokens: completionTokens,
            total_tokens: promptTokens + completionTokens,
          }

          latestMessage.content = accumulated
          latestMessage.status = 'completed'
          latestMessage.completed_at = nowIso()
          latestMessage.metadata = {
            ...latestMessage.metadata,
            usage,
            finish_reason: 'stop',
          }
          saveMockDatabase(database)
          cancelledMessageIds.delete(assistantMessage.id)

          send('message.usage', {
            message_id: assistantMessage.id,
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
      Connection: 'keep-alive',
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
  const config = database.llm_configs.find(
    (item) => item.id === conversation.llm_config_id && item.user_id === user.id,
  )
  if (!config || !config.enabled) {
    throw new MockHttpError(
      422,
      ErrorCode.LLM_CONFIG_INVALID,
      '当前会话没有可用的 LLM 配置，请先完成模型配置',
    )
  }

  const settings = getAISettingsForConversation(database, conversation.id)
  const template = database.persona_templates.find((item) => item.key === settings.persona_key)
  const replyText = buildAssistantPromptSettings(database, settings).reply(bodyContent)
  const now = nowIso()

  assistantMessage.metadata = {
    ...assistantMessage.metadata,
    model: config.model,
    llm_config_name: config.name,
    persona_key: settings.persona_key,
    persona_version: template?.version ?? settings.persona_version,
    ai_settings_snapshot: { ...settings },
  }
  assistantMessage.completed_at = null
  conversation.last_message_at = now
  conversation.updated_at = now
  saveMockDatabase(database)

  return buildMessageStreamResponse(userMessage, assistantMessage, replyText, requestId, signal)
}

/** 登录、注册、刷新、退出等认证接口的 Mock 实现。 */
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
      display_name?: string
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
      throw new MockHttpError(409, ErrorCode.RESOURCE_CONFLICT, '该用户名已被占用')
    }
    if (phone && database.users.some((user) => user.phone === phone)) {
      throw new MockHttpError(409, ErrorCode.RESOURCE_CONFLICT, '该手机号已被占用')
    }

    const user: MockUserRecord = {
      id: nextId('user'),
      username,
      phone,
      display_name: body.display_name?.trim() || username || phone || '新用户',
      avatar_url: null,
      status: 'active',
      created_at: nowIso(),
      password,
    }
    database.users.push(user)
    saveMockDatabase(database)
    return successResponse(toPublicUser(user), requestId, 201)
  }

  if (segments[1] === 'login' && method === 'POST') {
    const body = parseBody<{ identifier?: string; password?: string }>(init)
    const identifier = body.identifier?.trim() ?? ''
    const password = body.password ?? ''
    if (!identifier || !password) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '请输入用户名/手机号和密码')
    }

    const user = findUserByIdentifier(database, identifier)
    if (!user || user.password !== password) {
      throw new MockHttpError(401, ErrorCode.AUTH_INVALID_CREDENTIALS, '用户名、手机号或密码错误')
    }
    if (user.status !== 'active') {
      throw new MockHttpError(403, ErrorCode.ACCOUNT_DISABLED, '账号当前不可用')
    }

    return successResponse(issueSession(database, user), requestId)
  }

  if (segments[1] === 'refresh' && method === 'POST') {
    const refreshToken = getRefreshToken()
    if (!refreshToken?.startsWith(REFRESH_TOKEN_PREFIX)) {
      throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_EXPIRED, '登录状态已过期，请重新登录')
    }

    const tokenId = refreshToken.slice(REFRESH_TOKEN_PREFIX.length)
    const token = database.user_tokens.find(
      (item) => item.id === tokenId && item.revoked_at === null,
    )
    if (!token || new Date(token.refresh_expires_at).getTime() <= Date.now()) {
      throw new MockHttpError(401, ErrorCode.AUTH_TOKEN_EXPIRED, '登录状态已过期，请重新登录')
    }

    const user = database.users.find((item) => item.id === token.user_id)
    if (!user || user.status !== 'active') {
      throw new MockHttpError(403, ErrorCode.ACCOUNT_DISABLED, '账号当前不可用')
    }

    return successResponse(buildAuthSession(database, user, token), requestId)
  }

  if (segments[1] === 'logout' && method === 'POST') {
    const { token } = requireAuth(database, init)
    token.revoked_at = nowIso()
    token.revoke_reason = 'logout'
    saveMockDatabase(database)
    window.sessionStorage.removeItem(SESSION_KEY)
    return successResponse(null, requestId)
  }

  if (segments[1] === 'logout-all' && method === 'POST') {
    const { user } = requireAuth(database, init)
    const now = nowIso()
    for (const token of database.user_tokens) {
      if (token.user_id === user.id && !token.revoked_at) {
        token.revoked_at = now
        token.revoke_reason = 'logout_all'
      }
    }
    saveMockDatabase(database)
    window.sessionStorage.removeItem(SESSION_KEY)
    return successResponse(null, requestId)
  }

  if (segments[1] === 'me' && method === 'GET') {
    const { user } = requireAuth(database, init)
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

  const { user } = requireAuth(database, init)

  if (segments.length === 1 && method === 'GET') {
    const items = database.llm_configs
      .filter((item) => item.user_id === user.id)
      .map(toPublicLLMConfig)
    return successResponse({ items, next_cursor: null }, requestId)
  }

  if (segments.length === 1 && method === 'POST') {
    const body = parseBody<LLMConfigInput>(init)
    validateLLMConfigInput(body)
    const record = normalizeLLMConfigRecord(body, null, user.id)
    if (record.is_default) {
      for (const item of database.llm_configs) {
        if (item.user_id === user.id) {
          item.is_default = false
        }
      }
    }
    database.llm_configs.push(record)
    saveMockDatabase(database)
    return successResponse(toPublicLLMConfig(record), requestId, 201)
  }

  if (segments.length === 2 && (method === 'PATCH' || method === 'DELETE')) {
    const id = decodeURIComponent(segments[1])
    const index = database.llm_configs.findIndex(
      (item) => item.id === id && item.user_id === user.id,
    )
    if (index < 0) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, 'LLM 配置不存在')
    }

    if (method === 'DELETE') {
      const referenced = database.conversations.some((item) => item.llm_config_id === id)
      if (referenced) {
        throw new MockHttpError(
          409,
          ErrorCode.RESOURCE_CONFLICT,
          '该配置正在被会话引用，请先停用或切换会话模型',
        )
      }
      database.llm_configs.splice(index, 1)
      saveMockDatabase(database)
      return successResponse(null, requestId)
    }

    const body = parseBody<LLMConfigInput>(init)
    validateLLMConfigInput(body)
    const existing = database.llm_configs[index]
    const updated = normalizeLLMConfigRecord(body, existing, user.id)
    if (updated.is_default) {
      for (const item of database.llm_configs) {
        if (item.user_id === user.id && item.id !== id) {
          item.is_default = false
        }
      }
    }
    database.llm_configs[index] = updated
    saveMockDatabase(database)
    return successResponse(toPublicLLMConfig(updated), requestId)
  }

  if (segments.length === 3 && segments[2] === 'test' && method === 'POST') {
    const id = decodeURIComponent(segments[1])
    const config = database.llm_configs.find((item) => item.id === id && item.user_id === user.id)
    if (!config) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, 'LLM 配置不存在')
    }

    await sleep(520)
    const failed = /invalid|fail/i.test(config.base_url) || /invalid|fail/i.test(config.model)
    config.last_test_at = nowIso()
    config.last_test_status = failed ? 'failed' : 'success'
    config.last_test_message = failed
      ? '无法连接到模型服务，请检查 Base URL、密钥和模型名称'
      : '连接成功，模型响应正常'
    config.updated_at = nowIso()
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
      message: config.last_test_message,
      latency_ms: 520,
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

  const { user } = requireAuth(database, init)

  if (segments.length === 1) {
    if (method === 'GET') {
      const items = database.conversations
        .filter((item) => item.user_id === user.id)
        .sort(
          (left, right) =>
            new Date(right.last_message_at).getTime() - new Date(left.last_message_at).getTime(),
        )
        .map((item) => serializeConversation(item, database))
      return successResponse({ items, next_cursor: null }, requestId)
    }

    if (method === 'POST') {
      const body = parseBody<{ llm_config_id?: string | null }>(init)
      let selectedConfig: MockLLMConfigRecord | undefined
      if (body.llm_config_id) {
        selectedConfig = database.llm_configs.find(
          (item) => item.id === body.llm_config_id && item.user_id === user.id && item.enabled,
        )
        if (!selectedConfig) {
          throw new MockHttpError(422, ErrorCode.LLM_CONFIG_INVALID, '所选 LLM 配置不可用')
        }
      } else {
        selectedConfig =
          database.llm_configs.find(
            (item) => item.user_id === user.id && item.is_default && item.enabled,
          ) ?? database.llm_configs.find((item) => item.user_id === user.id && item.enabled)
      }

      const now = nowIso()
      const conversation: MockConversationRecord = {
        id: nextId('conv'),
        user_id: user.id,
        title: '新会话',
        llm_config_id: selectedConfig?.id ?? null,
        last_message_at: now,
        created_at: now,
        updated_at: now,
      }
      database.conversations.push(conversation)
      database.ai_settings.push(createDefaultAISettings(conversation.id, database))
      saveMockDatabase(database)
      return successResponse(serializeConversation(conversation, database), requestId, 201)
    }
  }

  if (segments.length === 2 && method === 'PATCH') {
    const conversation = getConversationForUser(database, user, decodeURIComponent(segments[1]))
    const body = parseBody<{ title?: string; llm_config_id?: string | null }>(init)

    if (body.title !== undefined) {
      const title = body.title.trim()
      if (!title || title.length > 100) {
        throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '会话标题需为 1～100 个字符')
      }
      conversation.title = title
    }

    if (body.llm_config_id !== undefined) {
      if (body.llm_config_id === null) {
        conversation.llm_config_id = null
      } else {
        const config = database.llm_configs.find(
          (item) => item.id === body.llm_config_id && item.user_id === user.id && item.enabled,
        )
        if (!config) {
          throw new MockHttpError(422, ErrorCode.LLM_CONFIG_INVALID, '所选 LLM 配置不可用')
        }
        conversation.llm_config_id = config.id
      }
    }

    conversation.updated_at = nowIso()
    saveMockDatabase(database)
    return successResponse(serializeConversation(conversation, database), requestId)
  }

  if (segments.length === 2 && method === 'DELETE') {
    const id = decodeURIComponent(segments[1])
    const conversation = getConversationForUser(database, user, id)
    database.messages = database.messages.filter((item) => item.conversation_id !== id)
    database.ai_settings = database.ai_settings.filter((item) => item.conversation_id !== id)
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

  const { user } = requireAuth(database, init)
  const conversation = getConversationForUser(database, user, decodeURIComponent(segments[1]))
  const settings = getAISettingsForConversation(database, conversation.id)

  if (segments.length === 3 && method === 'GET') {
    return successResponse(settings, requestId)
  }

  if (segments.length === 3 && method === 'PATCH') {
    const body = parseBody<AISettingsInput>(init)
    validateAISettingsInput(body, database)
    const template = database.persona_templates.find((item) => item.key === body.persona_key)
    settings.ai_name = body.ai_name.trim()
    settings.user_alias = body.user_alias.trim()
    settings.persona_key = body.persona_key
    settings.persona_version = template?.version ?? settings.persona_version
    settings.extra_instructions = body.extra_instructions.trim()
    settings.updated_at = nowIso()
    saveMockDatabase(database)
    return successResponse(settings, requestId)
  }

  if (segments.length === 4 && segments[3] === 'reset' && method === 'POST') {
    const defaults = createDefaultAISettings(conversation.id, database)
    settings.ai_name = defaults.ai_name
    settings.user_alias = defaults.user_alias
    settings.persona_key = defaults.persona_key
    settings.persona_version = defaults.persona_version
    settings.extra_instructions = ''
    settings.updated_at = nowIso()
    saveMockDatabase(database)
    return successResponse(settings, requestId)
  }

  return null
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

  const { user } = requireAuth(database, init)
  const conversation = getConversationForUser(database, user, decodeURIComponent(segments[1]))

  if (segments.length === 3 && method === 'GET') {
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 100)
    const cursor = Number(url.searchParams.get('cursor'))
    const allMessages = database.messages
      .filter((item) => item.conversation_id === conversation.id)
      .sort((left, right) => left.seq - right.seq)
    const eligibleMessages =
      Number.isFinite(cursor) && cursor > 0
        ? allMessages.filter((item) => item.seq < cursor)
        : allMessages
    const items = eligibleMessages.slice(-limit)
    const hasMore = eligibleMessages.length > items.length
    const nextCursor = hasMore && items.length > 0 ? String(items[0].seq) : null
    return successResponse({ items, next_cursor: nextCursor }, requestId)
  }

  if (segments.length === 3 && method === 'POST') {
    const body = parseBody<{ content?: string; client_message_id?: string }>(init)
    const content = body.content?.trim() ?? ''
    if (!content) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '消息内容不能为空')
    }
    if (content.length > 20_000) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '单条消息不能超过 20,000 个字符')
    }
    if (!body.client_message_id) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '缺少客户端消息 ID')
    }
    if (
      database.messages.some(
        (item) =>
          item.conversation_id === conversation.id &&
          item.client_message_id === body.client_message_id,
      )
    ) {
      throw new MockHttpError(409, ErrorCode.RESOURCE_CONFLICT, '该消息已经发送，请勿重复提交')
    }
    if (!conversation.llm_config_id) {
      throw new MockHttpError(
        422,
        ErrorCode.LLM_CONFIG_INVALID,
        '当前会话还没有可用的 LLM 配置，请先完成模型配置',
      )
    }

    const config = database.llm_configs.find(
      (item) => item.id === conversation.llm_config_id && item.user_id === user.id && item.enabled,
    )
    if (!config) {
      throw new MockHttpError(
        422,
        ErrorCode.LLM_CONFIG_INVALID,
        '当前会话没有可用的 LLM 配置，请先完成模型配置',
      )
    }

    const lastSeq = database.messages
      .filter((item) => item.conversation_id === conversation.id)
      .reduce((max, item) => Math.max(max, item.seq), 0)
    const now = nowIso()
    const userMessage: Message = {
      id: nextId('msg'),
      conversation_id: conversation.id,
      seq: lastSeq + 1,
      role: 'user',
      content,
      status: 'completed',
      reply_to_id: null,
      client_message_id: body.client_message_id,
      metadata: {},
      created_at: now,
      completed_at: now,
    }
    const assistantMessage: Message = {
      id: nextId('msg'),
      conversation_id: conversation.id,
      seq: lastSeq + 2,
      role: 'assistant',
      content: '',
      status: 'streaming',
      reply_to_id: userMessage.id,
      client_message_id: null,
      metadata: {},
      created_at: now,
      completed_at: null,
    }

    if (!conversation.title || conversation.title === '新会话') {
      const normalizedTitle = content.replace(/\s+/g, ' ')
      conversation.title =
        normalizedTitle.length > 30 ? `${normalizedTitle.slice(0, 29)}…` : normalizedTitle
    }
    conversation.last_message_at = now
    conversation.updated_at = now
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
        item.conversation_id === conversation.id &&
        item.role === 'assistant',
    )
    if (!message) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '消息不存在')
    }
    cancelledMessageIds.add(message.id)
    if (message.status === 'pending' || message.status === 'streaming') {
      message.status = 'canceled'
      message.completed_at = nowIso()
      saveMockDatabase(database)
    }
    return successResponse(message, requestId)
  }

  if (segments.length === 5 && method === 'POST' && segments[4] === 'retry') {
    const message = database.messages.find(
      (item) =>
        item.id === decodeURIComponent(segments[3]) &&
        item.conversation_id === conversation.id &&
        item.role === 'assistant',
    )
    if (!message) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '消息不存在')
    }
    if (!['failed', 'canceled', 'interrupted'].includes(message.status)) {
      throw new MockHttpError(409, ErrorCode.RESOURCE_CONFLICT, '当前消息状态不支持重试')
    }

    const userMessage = database.messages.find(
      (item) => item.id === message.reply_to_id && item.role === 'user',
    )
    if (!userMessage) {
      throw new MockHttpError(404, ErrorCode.RESOURCE_NOT_FOUND, '原用户消息不存在')
    }

    message.content = ''
    message.status = 'streaming'
    message.completed_at = null
    message.metadata = {
      ...message.metadata,
      error_code: null,
      error_message: null,
      finish_reason: null,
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

  if (
    segments[0] === 'users' &&
    segments[1] === 'me' &&
    segments.length === 2 &&
    method === 'PATCH'
  ) {
    const { user } = requireAuth(database, init)
    const body = parseBody<{ display_name?: string }>(init)
    const displayName = body.display_name?.trim() ?? ''
    if (!displayName || displayName.length > 50) {
      throw new MockHttpError(422, ErrorCode.VALIDATION_ERROR, '展示名称需为 1～50 个字符')
    }
    user.display_name = displayName
    saveMockDatabase(database)
    return successResponse(toPublicUser(user), requestId)
  }

  if (segments[0] === 'persona-templates' && segments.length === 1 && method === 'GET') {
    requireAuth(database, init)
    return successResponse({ items: database.persona_templates, next_cursor: null }, requestId)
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
