/**
 * 前端开发环境 Mock 数据仓库。
 *
 * 数据保存在浏览器 localStorage，仅用于在后端业务未完成时驱动页面交互。
 * 每次应用启动会把上次未完成生成的消息标记为 interrupted，模拟服务端异常恢复。
 */
import { ErrorCode } from '@/api/error-codes'
import type { AISettings, Message } from '@/types/models'

import type {
  MockConversationRecord,
  MockDatabase,
  MockLLMConfigRecord,
  MockUserRecord,
} from './types'

const DATABASE_KEY = 'sprig_ai_mock_database_v1'
const DATABASE_VERSION = 2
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
    display_name: '林晓',
    avatar_url: null,
    status: 'active',
    created_at: isoAt(-28 * DAY),
    password: 'sprig1234',
  }
}

function createSeedLLMConfigs(): MockLLMConfigRecord[] {
  return [
    {
      id: 'llm_deepseek',
      user_id: DEMO_USER_ID,
      name: 'DeepSeek 主力',
      protocol: 'openai_chat_completions',
      base_url: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      has_api_key: true,
      api_key_last4: 'k9f2',
      default_params: {
        temperature: 0.7,
        max_tokens: 2048,
        timeout_seconds: 60,
      },
      max_context_tokens: 64_000,
      is_default: true,
      enabled: true,
      last_test_at: isoAt(-2 * HOUR),
      last_test_status: 'success',
      last_test_message: '连接成功，模型响应正常',
      created_at: isoAt(-12 * DAY),
      updated_at: isoAt(-2 * HOUR),
    },
    {
      id: 'llm_claude',
      user_id: DEMO_USER_ID,
      name: 'Claude 长文分析',
      protocol: 'anthropic_messages',
      base_url: 'https://api.anthropic.com',
      model: 'claude-sonnet-4-5',
      has_api_key: true,
      api_key_last4: 'x8a1',
      default_params: {
        temperature: 0.5,
        max_tokens: 4096,
        timeout_seconds: 90,
      },
      max_context_tokens: 200_000,
      is_default: false,
      enabled: true,
      last_test_at: isoAt(-1 * DAY),
      last_test_status: 'success',
      last_test_message: '连接成功，模型响应正常',
      created_at: isoAt(-9 * DAY),
      updated_at: isoAt(-1 * DAY),
    },
    {
      id: 'llm_ollama',
      user_id: DEMO_USER_ID,
      name: '本地 Ollama',
      protocol: 'openai_chat_completions',
      base_url: 'http://localhost:11434/v1',
      model: 'qwen3:8b',
      has_api_key: false,
      api_key_last4: null,
      default_params: {
        temperature: 0.6,
        max_tokens: 2048,
        timeout_seconds: 120,
      },
      max_context_tokens: 32_768,
      is_default: false,
      enabled: true,
      last_test_at: null,
      last_test_status: null,
      last_test_message: null,
      created_at: isoAt(-4 * DAY),
      updated_at: isoAt(-4 * DAY),
    },
  ]
}

function createSeedConversations(): MockConversationRecord[] {
  return [
    {
      id: 'conv_product',
      user_id: DEMO_USER_ID,
      title: 'AI 助手产品定位',
      llm_config_id: 'llm_deepseek',
      last_message_at: isoAt(-12 * MINUTE),
      created_at: isoAt(-5 * DAY),
      updated_at: isoAt(-12 * MINUTE),
    },
    {
      id: 'conv_hangzhou',
      user_id: DEMO_USER_ID,
      title: '周末杭州两日游',
      llm_config_id: 'llm_claude',
      last_message_at: isoAt(-26 * HOUR),
      created_at: isoAt(-3 * DAY),
      updated_at: isoAt(-26 * HOUR),
    },
    {
      id: 'conv_vue',
      user_id: DEMO_USER_ID,
      title: 'Vue 3 状态管理边界',
      llm_config_id: 'llm_ollama',
      last_message_at: isoAt(-3 * DAY),
      created_at: isoAt(-4 * DAY),
      updated_at: isoAt(-3 * DAY),
    },
  ]
}

function createSeedAISettings(): AISettings[] {
  return [
    {
      id: 'ai_conv_product',
      conversation_id: 'conv_product',
      ai_name: '小芽',
      user_alias: '林晓',
      persona_key: 'warm_companion',
      persona_version: 1,
      extra_instructions: '回答时先给结论，再补充关键理由，不要连续追问。',
      created_at: isoAt(-5 * DAY),
      updated_at: isoAt(-2 * DAY),
    },
    {
      id: 'ai_conv_hangzhou',
      conversation_id: 'conv_hangzhou',
      ai_name: '小语',
      user_alias: '你',
      persona_key: 'rational_advisor',
      persona_version: 1,
      extra_instructions: '涉及行程时给出时间顺序和交通建议。',
      created_at: isoAt(-3 * DAY),
      updated_at: isoAt(-3 * DAY),
    },
    {
      id: 'ai_conv_vue',
      conversation_id: 'conv_vue',
      ai_name: '阿简',
      user_alias: '你',
      persona_key: 'concise_professional',
      persona_version: 1,
      extra_instructions: '',
      created_at: isoAt(-4 * DAY),
      updated_at: isoAt(-4 * DAY),
    },
  ]
}

function createSeedMessages(): Message[] {
  return [
    {
      id: 'msg_1',
      conversation_id: 'conv_product',
      seq: 1,
      role: 'user',
      content: '我想做一个轻量但有陪伴感的 AI 聊天应用，应该怎样定位？',
      status: 'completed',
      reply_to_id: null,
      client_message_id: 'seed_client_1',
      metadata: {},
      created_at: isoAt(-18 * MINUTE),
      completed_at: isoAt(-18 * MINUTE),
    },
    {
      id: 'msg_2',
      conversation_id: 'conv_product',
      seq: 2,
      role: 'assistant',
      content:
        '可以把它定位成**可定制的个人 AI 伙伴**，而不是另一个通用聊天壳。\n\n- 用户能决定 AI 怎么称呼自己、用什么语气说话\n- 每个会话可以拥有独立的人格设定\n- 模型连接由用户管理，不被单一厂商绑定\n- 第一版聚焦稳定聊天，不急着堆叠复杂 Agent 能力\n\n这样既保留了陪伴感，也有清晰的产品差异。',
      status: 'completed',
      reply_to_id: 'msg_1',
      client_message_id: null,
      metadata: {
        model: 'deepseek-chat',
        llm_config_name: 'DeepSeek 主力',
        persona_key: 'warm_companion',
        persona_version: 1,
        usage: {
          prompt_tokens: 186,
          completion_tokens: 112,
          total_tokens: 298,
        },
        finish_reason: 'stop',
      },
      created_at: isoAt(-17 * MINUTE),
      completed_at: isoAt(-17 * MINUTE),
    },
    {
      id: 'msg_3',
      conversation_id: 'conv_product',
      seq: 3,
      role: 'user',
      content: '如果用户只有一个人使用，还需要做权限隔离吗？',
      status: 'completed',
      reply_to_id: null,
      client_message_id: 'seed_client_2',
      metadata: {},
      created_at: isoAt(-13 * MINUTE),
      completed_at: isoAt(-13 * MINUTE),
    },
    {
      id: 'msg_4',
      conversation_id: 'conv_product',
      seq: 4,
      role: 'assistant',
      content:
        '仍然建议做。第一版可以从最简单的一条规则开始：**每个资源都带 `user_id`，所有查询都带所有权条件**。\n\n即使当前只面向单人部署，这层约束成本很低，却能避免后续开放注册、共享配置或增加管理员角色时重构整个数据访问层。',
      status: 'completed',
      reply_to_id: 'msg_3',
      client_message_id: null,
      metadata: {
        model: 'deepseek-chat',
        llm_config_name: 'DeepSeek 主力',
        persona_key: 'warm_companion',
        persona_version: 1,
        usage: {
          prompt_tokens: 242,
          completion_tokens: 98,
          total_tokens: 340,
        },
        finish_reason: 'stop',
      },
      created_at: isoAt(-12 * MINUTE),
      completed_at: isoAt(-12 * MINUTE),
    },
    {
      id: 'msg_5',
      conversation_id: 'conv_hangzhou',
      seq: 1,
      role: 'user',
      content: '周末从上海去杭州两天，想轻松一点，怎么安排比较合适？',
      status: 'completed',
      reply_to_id: null,
      client_message_id: 'seed_client_3',
      metadata: {},
      created_at: isoAt(-27 * HOUR),
      completed_at: isoAt(-27 * HOUR),
    },
    {
      id: 'msg_6',
      conversation_id: 'conv_hangzhou',
      seq: 2,
      role: 'assistant',
      content:
        '建议走“第一天西湖西线、第二天运河与街区”的节奏，不追求打卡数量。\n\n1. 周六上午高铁到杭州东站，先去酒店放行李\n2. 下午从曲院风荷走到茅家埠，傍晚在湖边吃饭\n3. 周日上午逛小河直街，下午留出返程缓冲\n\n这样步行强度适中，也有比较完整的杭州氛围。',
      status: 'completed',
      reply_to_id: 'msg_5',
      client_message_id: null,
      metadata: {
        model: 'claude-sonnet-4-5',
        llm_config_name: 'Claude 长文分析',
        persona_key: 'rational_advisor',
        persona_version: 1,
        usage: {
          prompt_tokens: 108,
          completion_tokens: 145,
          total_tokens: 253,
        },
        finish_reason: 'stop',
      },
      created_at: isoAt(-26 * HOUR),
      completed_at: isoAt(-26 * HOUR),
    },
    {
      id: 'msg_7',
      conversation_id: 'conv_vue',
      seq: 1,
      role: 'user',
      content: 'Vue 3 项目里，哪些状态适合放到 Pinia？',
      status: 'completed',
      reply_to_id: null,
      client_message_id: 'seed_client_4',
      metadata: {},
      created_at: isoAt(-3 * DAY),
      completed_at: isoAt(-3 * DAY),
    },
    {
      id: 'msg_8',
      conversation_id: 'conv_vue',
      seq: 2,
      role: 'assistant',
      content:
        '把 Pinia 留给**跨页面共享且不属于服务端缓存的客户端状态**。\n\n- 当前登录用户摘要：适合\n- 主题、侧栏折叠：适合\n- 会话列表、消息列表、表单数据：不建议\n- 当前请求的 loading / error：不建议\n\n换句话说，Pinia 不应该成为接口请求层。服务端数据由页面级 Composable 管理，需要共享时再同步到 Store。',
      status: 'completed',
      reply_to_id: 'msg_7',
      client_message_id: null,
      metadata: {
        model: 'qwen3:8b',
        llm_config_name: '本地 Ollama',
        persona_key: 'concise_professional',
        persona_version: 1,
        usage: {
          prompt_tokens: 92,
          completion_tokens: 131,
          total_tokens: 223,
        },
        finish_reason: 'stop',
      },
      created_at: isoAt(-3 * DAY),
      completed_at: isoAt(-3 * DAY),
    },
  ]
}

function createSeedDatabase(): MockDatabase {
  return {
    version: DATABASE_VERSION,
    users: [createDefaultUser()],
    user_tokens: [],
    llm_configs: createSeedLLMConfigs(),
    conversations: createSeedConversations(),
    ai_settings: createSeedAISettings(),
    messages: createSeedMessages(),
    persona_templates: [
      {
        key: 'warm_companion',
        name: '温暖陪伴型',
        description: '先理解感受，再给出回应，语气自然柔和，适合日常交流。',
        highlights: ['先共情再建议', '语气自然柔和', '不强行说教'],
        version: 1,
        is_default: true,
      },
      {
        key: 'rational_advisor',
        name: '理性顾问型',
        description: '先给结论，再拆解理由和步骤，表达客观清晰。',
        highlights: ['结论先行', '结构化分析', '给出可执行步骤'],
        version: 1,
        is_default: false,
      },
      {
        key: 'playful_humor',
        name: '轻松幽默型',
        description: '表达活泼，可适度幽默，但重要信息保持准确。',
        highlights: ['轻松活泼', '适度幽默', '重点不跑偏'],
        version: 1,
        is_default: false,
      },
      {
        key: 'concise_professional',
        name: '简洁专业型',
        description: '直接回答问题，控制篇幅，减少不必要的寒暄。',
        highlights: ['直接回答', '控制篇幅', '信息密度高'],
        version: 1,
        is_default: false,
      },
    ],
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
        error_code: ErrorCode.GENERATION_INTERRUPTED,
        error_message: '页面刷新或服务中断导致生成终止',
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
        Array.isArray(parsed.messages)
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
    database.persona_templates.find((template) => template.is_default) ??
    database.persona_templates[0]

  return {
    id: `ai_${crypto.randomUUID()}`,
    conversation_id: conversationId,
    ai_name: '小语',
    user_alias: '你',
    persona_key: defaultTemplate?.key ?? 'warm_companion',
    persona_version: defaultTemplate?.version ?? 1,
    extra_instructions: '',
    created_at: now,
    updated_at: now,
  }
}
