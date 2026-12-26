/**
 * 前端开发环境 Mock 数据仓库。
 *
 * 数据保存在浏览器 localStorage，仅用于在后端业务未完成时驱动页面交互。
 * 每次应用启动会把上次未完成生成的消息标记为 interrupted，模拟服务端异常恢复。
 */
import { ErrorCode } from '@/api/error-codes'
import type { AISettings, Message, MessageSnapshot, PersonaTemplate } from '@/types/models'

import { buildMockPersonaPrompt } from './personas'
import type {
  MockConversationRecord,
  MockDatabase,
  MockLLMConfigRecord,
  MockUserRecord,
} from './types'

const DATABASE_KEY = 'sprig_ai_mock_database_v1'
// 内置性格模板同步为 8 套并使用 personaPrompt 后递增版本，旧浏览器缓存会自动回退到新种子数据。
const DATABASE_VERSION = 7
const DEMO_USER_ID = 'user_demo'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

let initialized = false

function isoAt(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString()
}

function createDefaultUser(): MockUserRecord {
  return {
    id: DEMO_USER_ID,
    username: 'demo',
    phone: '13800138000',
    displayName: '林晓',
    avatarUrl: null,
    status: 'active',
    createdAt: isoAt(-28 * DAY),
    password: 'sprig1234',
  }
}

function createSeedLLMConfigs(): MockLLMConfigRecord[] {
  return [
    {
      id: 'llm_deepseek',
      userId: DEMO_USER_ID,
      name: 'DeepSeek 主力',
      protocol: 'chat_completions',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      hasApiKey: true,
      apiKeyLast4: 'k9f2',
      defaultParams: {
        temperature: 0.7,
        maxTokens: 2048,
        timeoutSeconds: 60,
      },
      maxContextTokens: 64_000,
      isDefault: true,
      enabled: true,
      lastTestAt: isoAt(-2 * HOUR),
      lastTestStatus: 'success',
      lastTestMessage: '连接成功，模型响应正常',
      createdAt: isoAt(-12 * DAY),
      updatedAt: isoAt(-2 * HOUR),
    },
    {
      id: 'llm_claude',
      userId: DEMO_USER_ID,
      name: 'Claude 长文分析',
      // 当前前端协议枚举只开放 Chat Completions 和 Responses，Mock 同步使用受支持值。
      protocol: 'responses',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-4-5',
      hasApiKey: true,
      apiKeyLast4: 'x8a1',
      defaultParams: {
        temperature: 0.5,
        maxTokens: 4096,
        timeoutSeconds: 90,
      },
      maxContextTokens: 200_000,
      isDefault: false,
      enabled: true,
      lastTestAt: isoAt(-1 * DAY),
      lastTestStatus: 'success',
      lastTestMessage: '连接成功，模型响应正常',
      createdAt: isoAt(-9 * DAY),
      updatedAt: isoAt(-1 * DAY),
    },
    {
      id: 'llm_ollama',
      userId: DEMO_USER_ID,
      name: '本地 Ollama',
      protocol: 'chat_completions',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen3:8b',
      hasApiKey: false,
      apiKeyLast4: null,
      defaultParams: {
        temperature: 0.6,
        maxTokens: 2048,
        timeoutSeconds: 120,
      },
      maxContextTokens: 32_768,
      isDefault: false,
      enabled: true,
      lastTestAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      createdAt: isoAt(-4 * DAY),
      updatedAt: isoAt(-4 * DAY),
    },
  ]
}

function createSeedConversations(): MockConversationRecord[] {
  return [
    {
      id: 'conv_product',
      userId: DEMO_USER_ID,
      title: 'AI 助手产品定位',
      status: 'active',
      deletedAt: null,
      archivedAt: null,
      llmConfigId: 'llm_deepseek',
      lastMessageAt: isoAt(-12 * MINUTE),
      createdAt: isoAt(-5 * DAY),
      updatedAt: isoAt(-12 * MINUTE),
    },
    {
      id: 'conv_hangzhou',
      userId: DEMO_USER_ID,
      title: '周末杭州两日游',
      status: 'active',
      deletedAt: null,
      archivedAt: null,
      llmConfigId: 'llm_claude',
      lastMessageAt: isoAt(-26 * HOUR),
      createdAt: isoAt(-3 * DAY),
      updatedAt: isoAt(-26 * HOUR),
    },
    {
      id: 'conv_vue',
      userId: DEMO_USER_ID,
      title: 'Vue 3 状态管理边界',
      status: 'active',
      deletedAt: null,
      archivedAt: null,
      llmConfigId: 'llm_ollama',
      lastMessageAt: isoAt(-3 * DAY),
      createdAt: isoAt(-4 * DAY),
      updatedAt: isoAt(-3 * DAY),
    },
  ]
}

function createSeedAISettings(): AISettings[] {
  const templates = createSeedPersonaTemplates()
  const getPersonaPrompt = (key: string): string =>
    buildMockPersonaPrompt(templates.find((template) => template.key === key))

  return [
    {
      id: 'ai_conv_product',
      conversationId: 'conv_product',
      aiName: '小芽',
      userAlias: '林晓',
      personaKey: 'gentle_sister',
      personaPrompt: getPersonaPrompt('gentle_sister'),
      createdAt: isoAt(-5 * DAY),
      updatedAt: isoAt(-2 * DAY),
    },
    {
      id: 'ai_conv_hangzhou',
      conversationId: 'conv_hangzhou',
      aiName: '小语',
      userAlias: '你',
      personaKey: 'cool_sister',
      personaPrompt: getPersonaPrompt('cool_sister'),
      createdAt: isoAt(-3 * DAY),
      updatedAt: isoAt(-3 * DAY),
    },
    {
      id: 'ai_conv_vue',
      conversationId: 'conv_vue',
      aiName: '阿简',
      userAlias: '你',
      personaKey: 'sharp_tongue',
      personaPrompt: getPersonaPrompt('sharp_tongue'),
      createdAt: isoAt(-4 * DAY),
      updatedAt: isoAt(-4 * DAY),
    },
  ]
}

function createSeedMessages(): Message[] {
  return [
    {
      id: 'msg_1',
      conversationId: 'conv_product',
      seq: 1,
      role: 'user',
      content: '我想做一个轻量但有陪伴感的 AI 聊天应用，应该怎样定位？',
      status: 'completed',
      replyToId: null,
      clientMessageId: 'seed_client_1',
      metadata: {},
      createdAt: isoAt(-18 * MINUTE),
      completedAt: isoAt(-18 * MINUTE),
    },
    {
      id: 'msg_2',
      conversationId: 'conv_product',
      seq: 2,
      role: 'assistant',
      content:
        '可以把它定位成**可定制的个人 AI 伙伴**，而不是另一个通用聊天壳。\n\n- 用户能决定 AI 怎么称呼自己、用什么语气说话\n- 每个会话可以拥有独立的人格设定\n- 模型连接由用户管理，不被单一厂商绑定\n- 第一版聚焦稳定聊天，不急着堆叠复杂 Agent 能力\n\n这样既保留了陪伴感，也有清晰的产品差异。',
      status: 'completed',
      replyToId: 'msg_1',
      clientMessageId: null,
      metadata: {
        model: 'deepseek-chat',
        llmConfigName: 'DeepSeek 主力',
        personaKey: 'gentle_sister',
        usage: {
          promptTokens: 186,
          completionTokens: 112,
          totalTokens: 298,
        },
        finishReason: 'stop',
      },
      createdAt: isoAt(-17 * MINUTE),
      completedAt: isoAt(-17 * MINUTE),
    },
    {
      id: 'msg_3',
      conversationId: 'conv_product',
      seq: 3,
      role: 'user',
      content: '如果用户只有一个人使用，还需要做权限隔离吗？',
      status: 'completed',
      replyToId: null,
      clientMessageId: 'seed_client_2',
      metadata: {},
      createdAt: isoAt(-13 * MINUTE),
      completedAt: isoAt(-13 * MINUTE),
    },
    {
      id: 'msg_4',
      conversationId: 'conv_product',
      seq: 4,
      role: 'assistant',
      content:
        '仍然建议做。第一版可以从最简单的一条规则开始：**每个资源都带 `userId`，所有查询都带所有权条件**。\n\n即使当前只面向单人部署，这层约束成本很低，却能避免后续开放注册、共享配置或增加管理员角色时重构整个数据访问层。',
      status: 'completed',
      replyToId: 'msg_3',
      clientMessageId: null,
      metadata: {
        model: 'deepseek-chat',
        llmConfigName: 'DeepSeek 主力',
        personaKey: 'gentle_sister',
        usage: {
          promptTokens: 242,
          completionTokens: 98,
          totalTokens: 340,
        },
        finishReason: 'stop',
      },
      createdAt: isoAt(-12 * MINUTE),
      completedAt: isoAt(-12 * MINUTE),
    },
    {
      id: 'msg_5',
      conversationId: 'conv_hangzhou',
      seq: 1,
      role: 'user',
      content: '周末从上海去杭州两天，想轻松一点，怎么安排比较合适？',
      status: 'completed',
      replyToId: null,
      clientMessageId: 'seed_client_3',
      metadata: {},
      createdAt: isoAt(-27 * HOUR),
      completedAt: isoAt(-27 * HOUR),
    },
    {
      id: 'msg_6',
      conversationId: 'conv_hangzhou',
      seq: 2,
      role: 'assistant',
      content:
        '建议走“第一天西湖西线、第二天运河与街区”的节奏，不追求打卡数量。\n\n1. 周六上午高铁到杭州东站，先去酒店放行李\n2. 下午从曲院风荷走到茅家埠，傍晚在湖边吃饭\n3. 周日上午逛小河直街，下午留出返程缓冲\n\n这样步行强度适中，也有比较完整的杭州氛围。',
      status: 'completed',
      replyToId: 'msg_5',
      clientMessageId: null,
      metadata: {
        model: 'claude-sonnet-4-5',
        llmConfigName: 'Claude 长文分析',
        personaKey: 'cool_sister',
        usage: {
          promptTokens: 108,
          completionTokens: 145,
          totalTokens: 253,
        },
        finishReason: 'stop',
      },
      createdAt: isoAt(-26 * HOUR),
      completedAt: isoAt(-26 * HOUR),
    },
    {
      id: 'msg_7',
      conversationId: 'conv_vue',
      seq: 1,
      role: 'user',
      content: 'Vue 3 项目里，哪些状态适合放到 Pinia？',
      status: 'completed',
      replyToId: null,
      clientMessageId: 'seed_client_4',
      metadata: {},
      createdAt: isoAt(-3 * DAY),
      completedAt: isoAt(-3 * DAY),
    },
    {
      id: 'msg_8',
      conversationId: 'conv_vue',
      seq: 2,
      role: 'assistant',
      content:
        '把 Pinia 留给**跨页面共享且不属于服务端缓存的客户端状态**。\n\n- 当前登录用户摘要：适合\n- 主题、侧栏折叠：适合\n- 会话列表、消息列表、表单数据：不建议\n- 当前请求的 loading / error：不建议\n\n换句话说，Pinia 不应该成为接口请求层。服务端数据由页面级 Composable 管理，需要共享时再同步到 Store。',
      status: 'completed',
      replyToId: 'msg_7',
      clientMessageId: null,
      metadata: {
        model: 'qwen3:8b',
        llmConfigName: '本地 Ollama',
        personaKey: 'sharp_tongue',
        usage: {
          promptTokens: 92,
          completionTokens: 131,
          totalTokens: 223,
        },
        finishReason: 'stop',
      },
      createdAt: isoAt(-3 * DAY),
      completedAt: isoAt(-3 * DAY),
    },
  ]
}

/**
 * 创建 Mock 性格模板种子。
 *
 * 单独抽成函数是为了让种子消息和消息快照复用同一份模板内容，
 * 避免页面展示的模板摘要与快照里的 personaPrompt 出现不一致。
 */
function createSeedPersonaTemplates(): PersonaTemplate[] {
  const templates: PersonaTemplate[] = [
    {
      key: 'gentle_sister',
      name: '温柔姐姐型',
      description: '温润稳重，先接住情绪，再慢慢把事情理清。',
      highlights: ['温润倾听', '稳稳接住', '不说教'],
      isDefault: true,
    },
    {
      key: 'soft_sweet',
      name: '软糯甜妹型',
      description: '轻快软糯，反应鲜活，会撒娇，但认真时不卖萌。',
      highlights: ['软糯轻快', '鲜活撒娇', '认真时收敛'],
      isDefault: false,
    },
    {
      key: 'bold_straight',
      name: '爽朗直率型',
      description: '爽快利落，有话直说，热心但不拿腔拿调。',
      highlights: ['爽朗直给', '热心不绕', '东北式幽默'],
      isDefault: false,
    },
    {
      key: 'bookish_wanderer',
      name: '江湖书卷型',
      description: '有书卷气也有江湖气，清醒有原则，讲人情但不和稀泥。',
      highlights: ['书卷气', '江湖义气', '清醒有原则'],
      isDefault: false,
    },
    {
      key: 'cool_sister',
      name: '高冷御姐型',
      description: '冷静克制，句短判断准，有距离感但不刻薄。',
      highlights: ['冷静克制', '句短判断强', '不刻意讨好'],
      isDefault: false,
    },
    {
      key: 'sharp_tongue',
      name: '毒舌吐槽型',
      description: '机敏犀利，先吐槽再给实话，有笑点也有边界。',
      highlights: ['犀利比喻', '吐槽问题', '不伤软肋'],
      isDefault: false,
    },
    {
      key: 'sly_clever',
      name: '腹黑机敏型',
      description: '观察敏锐，擅长看穿动机和言外之意，点到为止不操控。',
      highlights: ['洞察动机', '聪明调侃', '点到为止'],
      isDefault: false,
    },
    {
      key: 'mature_charm',
      name: '成熟风情型',
      description: '成熟自信，从容有魅力，会调侃但不低俗、不越界。',
      highlights: ['从容自信', '克制风情', '成熟调侃'],
      isDefault: false,
    },
  ]
  return templates.map((template) => ({
    ...template,
    personaPrompt: buildMockPersonaPrompt(template),
  }))
}

/**
 * 创建 Mock 后端的历史快照种子。
 *
 * 这些数据模拟真实后端在历史消息生成时写入的 message_snapshots：
 * - 通过 messageId 与助手消息一一对应，不冗余 conversationId；
 * - 固化当时的模型、协议、参数、人格和 token，修改当前配置不会回写这里；
 * - 只包含可展示的安全字段，不包含 API Key、Authorization 或固定系统规则；
 * - 预先为种子助手消息准备快照，便于直接演示“查看快照”页。
 */
function createSeedMessageSnapshots(): MessageSnapshot[] {
  const personaTemplates = createSeedPersonaTemplates()
  const getPersonaPrompt = (key: string): string =>
    buildMockPersonaPrompt(personaTemplates.find((template) => template.key === key))

  return [
    // conv_product 的第一条助手回复，使用 DeepSeek 配置和温柔姐姐型人格。
    {
      id: 'snapshot_msg_2',
      messageId: 'msg_2',
      llmConfigId: 'llm_deepseek',
      llmConfigName: 'DeepSeek 主力',
      protocol: 'chat_completions',
      model: 'deepseek-chat',
      modelParams: {
        temperature: 0.7,
        maxTokens: 2048,
        timeoutSeconds: 60,
      },
      personaKey: 'gentle_sister',
      personaPrompt: getPersonaPrompt('gentle_sister'),
      aiName: '小芽',
      userAlias: '林晓',
      promptTokens: 186,
      completionTokens: 112,
      totalTokens: 298,
      finishReason: 'stop',
      errorCode: null,
      errorMessage: null,
      createdAt: isoAt(-17 * MINUTE),
      updatedAt: isoAt(-17 * MINUTE),
    },
    // conv_product 的第二条助手回复，仍使用 DeepSeek 配置和温柔姐姐型人格。
    {
      id: 'snapshot_msg_4',
      messageId: 'msg_4',
      llmConfigId: 'llm_deepseek',
      llmConfigName: 'DeepSeek 主力',
      protocol: 'chat_completions',
      model: 'deepseek-chat',
      modelParams: {
        temperature: 0.7,
        maxTokens: 2048,
        timeoutSeconds: 60,
      },
      personaKey: 'gentle_sister',
      personaPrompt: getPersonaPrompt('gentle_sister'),
      aiName: '小芽',
      userAlias: '林晓',
      promptTokens: 242,
      completionTokens: 98,
      totalTokens: 340,
      finishReason: 'stop',
      errorCode: null,
      errorMessage: null,
      createdAt: isoAt(-12 * MINUTE),
      updatedAt: isoAt(-12 * MINUTE),
    },
    // conv_hangzhou 的助手回复，使用 Responses 协议和高冷御姐型人格。
    {
      id: 'snapshot_msg_6',
      messageId: 'msg_6',
      llmConfigId: 'llm_claude',
      llmConfigName: 'Claude 长文分析',
      protocol: 'responses',
      model: 'claude-sonnet-4-5',
      modelParams: {
        temperature: 0.5,
        maxTokens: 4096,
        timeoutSeconds: 90,
      },
      personaKey: 'cool_sister',
      personaPrompt: getPersonaPrompt('cool_sister'),
      aiName: '小语',
      userAlias: '你',
      promptTokens: 108,
      completionTokens: 145,
      totalTokens: 253,
      finishReason: 'stop',
      errorCode: null,
      errorMessage: null,
      createdAt: isoAt(-26 * HOUR),
      updatedAt: isoAt(-26 * HOUR),
    },
    // conv_vue 的助手回复，使用本地 Ollama 配置和毒舌吐槽型人格。
    {
      id: 'snapshot_msg_8',
      messageId: 'msg_8',
      llmConfigId: 'llm_ollama',
      llmConfigName: '本地 Ollama',
      protocol: 'chat_completions',
      model: 'qwen3:8b',
      modelParams: {
        temperature: 0.6,
        maxTokens: 2048,
        timeoutSeconds: 120,
      },
      personaKey: 'sharp_tongue',
      personaPrompt: getPersonaPrompt('sharp_tongue'),
      aiName: '阿简',
      userAlias: '你',
      promptTokens: 92,
      completionTokens: 131,
      totalTokens: 223,
      finishReason: 'stop',
      errorCode: null,
      errorMessage: null,
      createdAt: isoAt(-3 * DAY),
      updatedAt: isoAt(-3 * DAY),
    },
  ]
}

/** 创建完整的 Mock 数据库初始状态，所有表在同一版本下一起生成，保证外键语义一致。 */
function createSeedDatabase(): MockDatabase {
  return {
    version: DATABASE_VERSION,
    users: [createDefaultUser()],
    userTokens: [],
    llmConfigs: createSeedLLMConfigs(),
    conversations: createSeedConversations(),
    aiSettings: createSeedAISettings(),
    messages: createSeedMessages(),
    messageSnapshots: createSeedMessageSnapshots(),
    personaTemplates: createSeedPersonaTemplates(),
  }
}

/** 首次加载时初始化种子数据，并修复上次浏览器关闭时遗留的 pending/streaming 消息。 */
export function ensureMockDatabase(): void {
  if (initialized) {
    return
  }

  const database = loadMockDatabase()
  let changed = false
  for (const message of database.messages) {
    if (message.status === 'pending' || message.status === 'streaming') {
      message.status = 'interrupted'
      message.metadata = {
        ...message.metadata,
        errorCode: ErrorCode.GENERATION_INTERRUPTED,
        errorMessage: '页面刷新或服务中断导致生成终止',
      }
      // Mock 模拟后端重启恢复：消息变成 interrupted 时，快照也要补上同一错误，
      // 否则用户进入“查看快照”页会看到一条仍在生成中的空记录。
      const snapshot = database.messageSnapshots.find((item) => item.messageId === message.id)
      if (snapshot) {
        snapshot.errorCode = ErrorCode.GENERATION_INTERRUPTED
        snapshot.errorMessage = '页面刷新或服务中断导致生成终止'
        snapshot.finishReason = null
        snapshot.updatedAt = isoAt(0)
      }
      changed = true
    }
  }
  if (changed) {
    saveMockDatabase(database)
  }
  initialized = true
}

/** 读取本地数据库；结构不存在或版本不匹配时用种子数据重新初始化。 */
export function loadMockDatabase(): MockDatabase {
  const raw = window.localStorage.getItem(DATABASE_KEY)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<MockDatabase>
      if (
        parsed.version === DATABASE_VERSION &&
        Array.isArray(parsed.users) &&
        Array.isArray(parsed.conversations) &&
        Array.isArray(parsed.messages) &&
        Array.isArray(parsed.messageSnapshots)
      ) {
        return parsed as MockDatabase
      }
    } catch {
      // Invalid local mock data is replaced by the seed database.
    }
  }

  const seed = createSeedDatabase()
  saveMockDatabase(seed)
  return seed
}

export function saveMockDatabase(database: MockDatabase): void {
  window.localStorage.setItem(DATABASE_KEY, JSON.stringify(database))
}

export function createDefaultAISettings(
  conversationId: string,
  database: MockDatabase,
): AISettings {
  const now = isoAt(0)
  const defaultTemplate =
    database.personaTemplates.find((template) => template.isDefault) ?? database.personaTemplates[0]

  return {
    id: `ai_${crypto.randomUUID()}`,
    conversationId: conversationId,
    aiName: '小语',
    userAlias: '你',
    personaKey: defaultTemplate?.key ?? 'gentle_sister',
    personaPrompt: buildMockPersonaPrompt(defaultTemplate),
    createdAt: now,
    updatedAt: now,
  }
}
