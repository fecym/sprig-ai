<script setup lang="ts">
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Clock3,
  Gauge,
  History,
  Info,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  UserRound,
} from '@lucide/vue'
import { NAlert, NButton, NSpin, NTag } from 'naive-ui'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { messagesApi } from '@/api/messages'
import { getProtocolLabel } from '@/features/llm-config/constants'
import type { MessageSnapshot } from '@/types/models'
import { getErrorMessage } from '@/utils/error'
import { formatDateTime } from '@/utils/format'

/**
 * 模型参数展示名称映射。
 *
 * 后端 model_params 是 JSONB，可能保存 camelCase（新配置）或 snake_case（历史数据）；
 * 这里只负责把常见键翻译成更适合阅读的标签，未知键会原样展示，避免丢数据。
 */
const MODEL_PARAM_LABELS = new Map<string, string>([
  ['temperature', 'Temperature'],
  ['maxTokens', '最大输出 Token'],
  ['max_tokens', '最大输出 Token'],
  ['topP', 'Top P'],
  ['top_p', 'Top P'],
  ['timeoutSeconds', '超时时间（秒）'],
  ['timeout_seconds', '超时时间（秒）'],
])

/** 将模型返回的 finishReason 转成用户可读文案，同时保留原始值便于排查。 */
const FINISH_REASON_LABELS = new Map<string, string>([
  ['stop', '正常结束'],
  ['length', '达到输出上限'],
  ['content_filter', '内容过滤'],
  ['tool_calls', '工具调用'],
  ['canceled', '用户停止'],
])

const route = useRoute()
const router = useRouter()

/*
 * 快照页是纯只读页面：
 * - snapshot 保存后端返回的快照；
 * - isLoading/loadError 驱动加载态和错误态；
 * - 页面没有任何新增、修改或“生成快照”的请求，快照生命周期完全由后端维护。
 */
const snapshot = ref<MessageSnapshot | null>(null)
const isLoading = ref(true)
const loadError = ref('')
// 每次加载递增，用于丢弃快速切换路由时晚到的旧响应，防止旧数据覆盖新路由页面。
let requestToken = 0

// 路由参数同时携带会话 ID 和消息 ID，既用于接口定位，也用于返回原会话。
const conversationId = computed(() =>
  typeof route.params.conversationId === 'string' ? route.params.conversationId : '',
)
const messageId = computed(() =>
  typeof route.params.messageId === 'string' ? route.params.messageId : '',
)

// 历史协议值可能为空或已下线，统一兜底为“未记录”，保证页面不会因为展示映射报错。
const protocolLabel = computed(() =>
  snapshot.value?.protocol ? getProtocolLabel(snapshot.value.protocol) : '未记录',
)

/**
 * 根据快照结果计算状态标签。
 *
 * 后端只有在失败时写入 errorCode，用户主动停止时写入 finishReason=canceled；
 * 其他有快照的终态统一按“生成完成”展示。
 */
const snapshotStatusType = computed<'success' | 'warning' | 'error'>(() => {
  if (snapshot.value?.errorCode !== null && snapshot.value?.errorCode !== undefined) {
    return 'error'
  }
  if (snapshot.value?.finishReason === 'canceled') {
    return 'warning'
  }
  return 'success'
})

const snapshotStatusLabel = computed(() => {
  if (snapshotStatusType.value === 'error') {
    return '生成异常'
  }
  if (snapshotStatusType.value === 'warning') {
    return '已停止'
  }
  return '生成完成'
})

// 把 modelParams 对象转换为稳定的展示数组，模板只负责渲染，不再做对象遍历逻辑。
const modelParamEntries = computed(() =>
  Object.entries(snapshot.value?.modelParams ?? {}).map(([key, value]) => ({
    key: key,
    label: MODEL_PARAM_LABELS.get(key) ?? key,
    value: formatParamValue(value),
  })),
)

// 结束原因同时显示中文说明和原始枚举值，便于普通用户理解，也方便开发排查。
const finishReasonLabel = computed(() => {
  const reason = snapshot.value?.finishReason
  if (!reason) {
    return '未记录'
  }
  const label = FINISH_REASON_LABELS.get(reason)
  return label ? `${label}（${reason}）` : reason
})

// 错误码为空时展示“无”；0 也是有效数值，因此不能用 truthy 判断。
const errorCodeLabel = computed(() =>
  snapshot.value?.errorCode === null || snapshot.value?.errorCode === undefined
    ? '无'
    : String(snapshot.value.errorCode),
)

/** 将 JSON 参数值转成可读文本；对象类参数直接序列化，避免显示 [object Object]。 */
function formatParamValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '未设置'
  }
  if (typeof value === 'boolean') {
    return value ? '开启' : '关闭'
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value)
  }
  return JSON.stringify(value) ?? String(value)
}

/** Token 数字使用本地化千分位，长上下文场景下更容易快速识别数量级。 */
function formatTokenCount(value: number): string {
  return value.toLocaleString('zh-CN')
}

/**
 * 加载当前路由对应的消息快照。
 *
 * 处理顺序：
 * 1. 从路由读取会话 ID 和消息 ID，缺少任一参数时直接给出错误提示；
 * 2. 通过 messagesApi.getSnapshot 调用后端只读接口；
 * 3. 用 requestToken 丢弃过期响应，防止快速切换路由时旧结果覆盖新页面；
 * 4. 将加载状态和异常统一收敛到 isLoading/loadError，模板只做状态渲染。
 */
async function loadSnapshot(): Promise<void> {
  const cid = conversationId.value
  const mid = messageId.value
  const currentToken = ++requestToken

  // 路由参数不完整时不要发请求，避免产生无意义的 404 或越权请求。
  if (!cid || !mid) {
    snapshot.value = null
    loadError.value = '缺少会话或消息标识，无法定位消息快照'
    isLoading.value = false
    return
  }

  isLoading.value = true
  loadError.value = ''
  try {
    const result = await messagesApi.getSnapshot(cid, mid)
    // 等待接口期间路由可能已经变化；只有最后一次请求可以写入页面状态。
    if (currentToken !== requestToken) {
      return
    }
    snapshot.value = result
  } catch (error) {
    if (currentToken !== requestToken) {
      return
    }
    snapshot.value = null
    loadError.value = getErrorMessage(error, '加载消息快照失败')
  } finally {
    if (currentToken === requestToken) {
      isLoading.value = false
    }
  }
}

/**
 * 返回当前会话聊天页。
 *
 * 不使用 router.back()，因为用户可能直接打开快照页或刷新页面，此时浏览器历史中没有
 * 可返回的聊天页；显式携带 conversationId 跳转更稳定，也能恢复原会话上下文。
 */
async function goBackToChat(): Promise<void> {
  if (conversationId.value) {
    await router.push({ name: 'chat', params: { conversationId: conversationId.value } })
    return
  }
  await router.push({ name: 'chat' })
}

/**
 * 返回快照列表页。
 *
 * 用户既可能从聊天消息入口进入详情，也可能从顶部“查看快照”列表进入；
 * 单独提供返回列表按钮，避免只能依赖浏览器后退才能回到列表。
 */
async function goBackToList(): Promise<void> {
  await router.push({ name: 'snapshot-list' })
}

// conversationId 或 messageId 变化时重新加载；immediate 保证首次进入页面立即发起请求。
watch(
  [conversationId, messageId],
  () => {
    void loadSnapshot()
  },
  { immediate: true },
)
</script>

<template>
  <div class="snapshot-page">
    <div class="snapshot-page__inner">
      <header class="snapshot-header">
        <div>
          <p class="snapshot-header__eyebrow">GENERATION SNAPSHOT</p>
          <h1 class="snapshot-header__title">消息快照</h1>
          <p class="snapshot-header__description">
            查看后端为这条助手回复保存的快照记录，包括生成时使用的模型、人格、称呼与 token
            用量。后续修改会话配置不会改写这里。
          </p>
        </div>

        <div class="snapshot-header__actions">
          <NButton secondary size="large" @click="goBackToList">
            <template #icon>
              <History :size="17" />
            </template>
            返回列表
          </NButton>
          <NButton secondary size="large" @click="goBackToChat">
            <template #icon>
              <ArrowLeft :size="17" />
            </template>
            返回聊天
          </NButton>
        </div>
      </header>

      <div v-if="isLoading" class="snapshot-state">
        <NSpin size="medium" />
        <p>正在加载消息快照…</p>
      </div>

      <div v-else-if="loadError" class="snapshot-state snapshot-state--error">
        <span class="snapshot-state__icon"><CircleAlert :size="24" /></span>
        <h2>消息快照加载失败</h2>
        <p>{{ loadError }}</p>
        <div class="snapshot-state__actions">
          <NButton type="primary" secondary @click="loadSnapshot">
            <template #icon>
              <RefreshCw :size="15" />
            </template>
            重新加载
          </NButton>
          <NButton secondary @click="goBackToChat">返回聊天</NButton>
        </div>
      </div>

      <!-- 只有后端快照读取成功后才渲染内容区，页面不负责补造或修改快照字段。 -->
      <template v-else-if="snapshot">
        <!-- 概览区：集中展示模型名称、生成状态和消息定位信息。 -->
        <section class="snapshot-hero">
          <div class="snapshot-hero__identity">
            <span class="snapshot-hero__icon"><Sparkles :size="22" /></span>
            <div class="snapshot-hero__copy">
              <div class="snapshot-hero__title-row">
                <h2>{{ snapshot.llmConfigName || snapshot.model || '未知模型配置' }}</h2>
                <NTag :type="snapshotStatusType" size="small" :bordered="false">
                  {{ snapshotStatusLabel }}
                </NTag>
              </div>
              <p>{{ snapshot.model || '未记录模型名称' }} · {{ protocolLabel }}</p>
            </div>
          </div>

          <dl class="snapshot-hero__meta">
            <div>
              <dt><Clock3 :size="14" /> 生成时间</dt>
              <dd>{{ formatDateTime(snapshot.createdAt) || '未知' }}</dd>
            </div>
            <div>
              <dt><Info :size="14" /> 消息 ID</dt>
              <dd class="snapshot-hero__mono">{{ snapshot.messageId }}</dd>
            </div>
          </dl>
        </section>

        <!-- 详情区分成模型、人格、Token 和诊断四块，字段变化时便于局部扩展。 -->
        <div class="snapshot-grid">
          <!-- 模型区块只展示历史快照，不会读取用户当前已修改的 LLM 配置。 -->
          <section class="snapshot-card">
            <div class="snapshot-card__heading">
              <span class="snapshot-card__icon"><SlidersHorizontal :size="18" /></span>
              <div>
                <h2>模型配置</h2>
                <p>本次生成实际使用的 LLM 连接与参数。</p>
              </div>
            </div>

            <dl class="snapshot-facts">
              <div>
                <dt>配置名称</dt>
                <dd>{{ snapshot.llmConfigName || '未记录' }}</dd>
              </div>
              <div>
                <dt>响应协议</dt>
                <dd>{{ protocolLabel }}</dd>
              </div>
              <div>
                <dt>模型</dt>
                <dd class="snapshot-facts__mono">{{ snapshot.model || '未记录' }}</dd>
              </div>
              <div>
                <dt>配置 ID</dt>
                <dd class="snapshot-facts__mono snapshot-facts__id">
                  {{ snapshot.llmConfigId || '未记录' }}
                </dd>
              </div>
            </dl>

            <div class="snapshot-params">
              <h3>模型参数</h3>
              <div v-if="modelParamEntries.length > 0" class="snapshot-params__grid">
                <div v-for="entry in modelParamEntries" :key="entry.key" class="snapshot-param">
                  <span>{{ entry.label }}</span>
                  <strong>{{ entry.value }}</strong>
                </div>
              </div>
              <p v-else class="snapshot-empty-text">本次生成没有记录模型参数。</p>
            </div>
          </section>

          <!-- personaPrompt 是会话中可见/可编辑的人格副本，不包含服务端固定安全规则。 -->
          <section class="snapshot-card">
            <div class="snapshot-card__heading">
              <span class="snapshot-card__icon"><UserRound :size="18" /></span>
              <div>
                <h2>人格与称呼</h2>
                <p>生成时固定的 AI 自称、用户称呼和人格提示词。</p>
              </div>
            </div>

            <dl class="snapshot-facts">
              <div>
                <dt>AI 自称</dt>
                <dd>{{ snapshot.aiName || '未记录' }}</dd>
              </div>
              <div>
                <dt>对用户称呼</dt>
                <dd>{{ snapshot.userAlias || '未记录' }}</dd>
              </div>
              <div class="snapshot-facts__wide">
                <dt>性格模板 key</dt>
                <dd class="snapshot-facts__mono">{{ snapshot.personaKey || '未记录' }}</dd>
              </div>
            </dl>

            <div class="snapshot-prompt">
              <h3>人格提示词快照</h3>
              <p v-if="snapshot.personaPrompt">{{ snapshot.personaPrompt }}</p>
              <p v-else class="snapshot-empty-text">本次生成没有记录人格提示词。</p>
            </div>
          </section>

          <!-- Token 用量原样展示后端记录；0 可能表示未返回用量或尚未补齐。 -->
          <section class="snapshot-card">
            <div class="snapshot-card__heading">
              <span class="snapshot-card__icon"><Gauge :size="18" /></span>
              <div>
                <h2>Token 用量</h2>
                <p>模型返回的输入、输出和总 token 记录。</p>
              </div>
            </div>

            <div class="snapshot-usage">
              <div class="snapshot-usage__item">
                <strong>{{ formatTokenCount(snapshot.promptTokens) }}</strong>
                <span>输入 Token</span>
              </div>
              <div class="snapshot-usage__item">
                <strong>{{ formatTokenCount(snapshot.completionTokens) }}</strong>
                <span>输出 Token</span>
              </div>
              <div class="snapshot-usage__item snapshot-usage__item--total">
                <strong>{{ formatTokenCount(snapshot.totalTokens) }}</strong>
                <span>总 Token</span>
              </div>
            </div>
          </section>

          <!-- 诊断区只展示后端已脱敏的可读错误信息，不把上游敏感原文带到前端。 -->
          <section
            class="snapshot-card"
            :class="{
              'snapshot-card--error': snapshotStatusType === 'error',
              'snapshot-card--warning': snapshotStatusType === 'warning',
            }"
          >
            <div class="snapshot-card__heading">
              <span class="snapshot-card__icon snapshot-card__icon--status">
                <CircleCheck v-if="snapshotStatusType === 'success'" :size="18" />
                <CircleAlert v-else :size="18" />
              </span>
              <div>
                <h2>结果与诊断</h2>
                <p>生成结束原因及失败时的可读错误信息。</p>
              </div>
            </div>

            <dl class="snapshot-facts">
              <div>
                <dt>结束原因</dt>
                <dd>{{ finishReasonLabel }}</dd>
              </div>
              <div>
                <dt>错误码</dt>
                <dd :class="{ 'snapshot-facts__error': snapshot.errorCode !== null }">
                  {{ errorCodeLabel }}
                </dd>
              </div>
              <div>
                <dt>更新时间</dt>
                <dd>{{ formatDateTime(snapshot.updatedAt) || '未知' }}</dd>
              </div>
              <div>
                <dt>快照 ID</dt>
                <dd class="snapshot-facts__mono snapshot-facts__id">{{ snapshot.id }}</dd>
              </div>
            </dl>

            <div v-if="snapshot.errorMessage" class="snapshot-error-box">
              <CircleAlert :size="15" />
              <span>{{ snapshot.errorMessage }}</span>
            </div>
            <div v-else-if="snapshot.errorCode === null" class="snapshot-ok-box">
              <CircleCheck :size="15" />
              <span>本次生成未记录异常。</span>
            </div>
          </section>
        </div>

        <NAlert type="info" :show-icon="false">
          本页只展示生成时的安全字段，不包含 API Key、Authorization 或服务端固定系统规则。
        </NAlert>
      </template>
    </div>
  </div>
</template>

<style scoped lang="scss">
/* 页面骨架：延续设置页的留白和品牌色，让快照页与现有界面保持统一。 */
.snapshot-page {
  min-height: 100%;
  background:
    radial-gradient(circle at 88% 0%, rgb(47 125 91 / 8%), transparent 30%),
    var(--color-surface-page, #f4f7f4);
}

.snapshot-page__inner {
  display: flex;
  width: min(1080px, 100%);
  flex-direction: column;
  gap: 22px;
  margin: 0 auto;
  padding: 38px 24px 64px;
}

.snapshot-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

.snapshot-header__eyebrow {
  margin: 0 0 8px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.16em;
}

.snapshot-header__title {
  margin: 0;
  font-size: clamp(28px, 4vw, 38px);
  letter-spacing: -0.035em;
}

.snapshot-header__description {
  max-width: 680px;
  margin: 12px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 14px;
  line-height: 1.7;
}

.snapshot-header__actions {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 9px;
}

.snapshot-state {
  display: flex;
  min-height: 360px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 11px;
  padding: 36px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background: var(--color-surface-card, #fff);
  color: var(--color-text-secondary, #64736b);
  text-align: center;
}

.snapshot-state h2 {
  margin: 4px 0 0;
  color: var(--color-text-primary, #18231d);
}

.snapshot-state p {
  max-width: 460px;
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
}

.snapshot-state__icon {
  display: grid;
  width: 56px;
  height: 56px;
  place-items: center;
  border-radius: 17px;
  background: rgb(196 75 75 / 9%);
  color: var(--color-error, #c44b4b);
}

.snapshot-state__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 9px;
  margin-top: 4px;
}

/* 概览卡片：优先显示模型和结果状态，消息 ID 在桌面端截断、移动端允许换行。 */
.snapshot-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 24px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background:
    linear-gradient(120deg, rgb(229 242 235 / 78%), rgb(255 255 255 / 94%) 48%),
    var(--color-surface-card, #fff);
  box-shadow: 0 8px 28px rgb(24 35 29 / 4%);
}

.snapshot-hero__identity {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 14px;
}

.snapshot-hero__icon {
  display: grid;
  width: 54px;
  height: 54px;
  flex: none;
  place-items: center;
  border-radius: 17px;
  background: linear-gradient(145deg, #3b9370, #246349);
  color: #fff;
  box-shadow: 0 10px 24px rgb(47 125 91 / 20%);
}

.snapshot-hero__copy {
  min-width: 0;
}

.snapshot-hero__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
}

.snapshot-hero__title-row h2 {
  margin: 0;
  overflow: hidden;
  font-size: 21px;
  letter-spacing: -0.02em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snapshot-hero__copy p {
  margin: 7px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.snapshot-hero__meta {
  display: flex;
  flex: none;
  gap: 24px;
  margin: 0;
}

.snapshot-hero__meta div {
  min-width: 0;
}

.snapshot-hero__meta dt {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.snapshot-hero__meta dd {
  max-width: 260px;
  margin: 5px 0 0;
  overflow: hidden;
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snapshot-hero__mono {
  font-family: var(--font-mono, monospace);
  font-size: 10px !important;
  font-weight: 500 !important;
}

/* 详情卡片：桌面端两列展示四类信息，窄屏由下方媒体查询降为单列。 */
.snapshot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.snapshot-card {
  min-width: 0;
  padding: 22px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background: var(--color-surface-card, #fff);
  box-shadow: 0 8px 28px rgb(24 35 29 / 4%);
}

.snapshot-card--error {
  border-color: rgb(196 75 75 / 24%);
}

.snapshot-card--warning {
  border-color: rgb(184 119 33 / 26%);
}

.snapshot-card__heading {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-bottom: 18px;
}

.snapshot-card__icon {
  display: grid;
  width: 38px;
  height: 38px;
  flex: none;
  place-items: center;
  border-radius: 12px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.snapshot-card--error .snapshot-card__icon--status {
  background: rgb(196 75 75 / 9%);
  color: var(--color-error, #c44b4b);
}

.snapshot-card--warning .snapshot-card__icon--status {
  background: rgb(184 119 33 / 10%);
  color: var(--color-warning, #b87721);
}

.snapshot-card__heading h2 {
  margin: 0;
  font-size: 16px;
}

.snapshot-card__heading p {
  margin: 3px 0 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
  line-height: 1.5;
}

.snapshot-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 15px 18px;
  margin: 0;
}

.snapshot-facts div {
  min-width: 0;
}

.snapshot-facts__wide {
  grid-column: 1 / -1;
}

.snapshot-facts dt {
  margin: 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.snapshot-facts dd {
  margin: 5px 0 0;
  overflow: hidden;
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snapshot-facts__mono {
  font-family: var(--font-mono, monospace);
  font-size: 11px !important;
  font-weight: 500 !important;
}

.snapshot-facts__id {
  font-size: 10px !important;
  overflow-wrap: anywhere;
  text-overflow: clip;
  white-space: normal;
}

.snapshot-facts__error {
  color: var(--color-error, #c44b4b) !important;
}

.snapshot-params,
.snapshot-prompt {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

.snapshot-params h3,
.snapshot-prompt h3 {
  margin: 0 0 11px;
  color: var(--color-text-secondary, #64736b);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
}

.snapshot-params__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
}

.snapshot-param {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--color-surface-subtle, #eef4ef);
}

.snapshot-param span {
  display: block;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.snapshot-param strong {
  display: block;
  margin-top: 4px;
  color: var(--color-text-primary, #18231d);
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.snapshot-prompt p {
  margin: 0;
  padding: 14px;
  border-left: 3px solid var(--color-brand-primary, #2f7d5b);
  border-radius: 0 11px 11px 0;
  background: var(--color-surface-subtle, #eef4ef);
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  line-height: 1.8;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.snapshot-usage {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.snapshot-usage__item {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 18px 10px;
  border-radius: 13px;
  background: var(--color-surface-subtle, #eef4ef);
}

.snapshot-usage__item--total {
  background: var(--color-brand-soft, #e5f2eb);
}

.snapshot-usage__item strong {
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 22px;
  letter-spacing: -0.03em;
}

.snapshot-usage__item span {
  margin-top: 4px;
  color: var(--color-text-secondary, #64736b);
  font-size: 10px;
}

.snapshot-error-box,
.snapshot-ok-box {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 18px;
  padding: 12px;
  border-radius: 11px;
  font-size: 12px;
  line-height: 1.65;
}

.snapshot-error-box {
  background: rgb(196 75 75 / 7%);
  color: var(--color-error, #c44b4b);
}

.snapshot-ok-box {
  background: rgb(47 125 91 / 7%);
  color: var(--color-success, #2f7d5b);
}

.snapshot-error-box svg,
.snapshot-ok-box svg {
  flex: none;
  margin-top: 2px;
}

.snapshot-empty-text {
  margin: 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 12px;
}

/* 响应式布局：头部按钮、概览和详情卡片在移动端改为纵向排列。 */
@media (max-width: 880px) {
  .snapshot-page__inner {
    padding: 26px 14px 44px;
  }

  .snapshot-header,
  .snapshot-hero {
    align-items: flex-start;
    flex-direction: column;
  }

  .snapshot-header__actions {
    width: 100%;
  }

  .snapshot-hero__meta {
    width: 100%;
    flex-wrap: wrap;
  }

  .snapshot-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .snapshot-facts,
  .snapshot-usage {
    grid-template-columns: 1fr;
  }

  .snapshot-hero__title-row h2 {
    white-space: normal;
  }

  .snapshot-hero__meta {
    flex-direction: column;
    gap: 12px;
  }

  .snapshot-hero__meta dd {
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
}
</style>
