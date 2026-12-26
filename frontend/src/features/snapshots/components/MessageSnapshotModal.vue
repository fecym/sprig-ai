<script setup lang="ts">
import {
  CircleAlert,
  CircleCheck,
  Clock3,
  Gauge,
  Info,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  X,
} from '@lucide/vue'
import { NAlert, NButton, NModal, NSpin, NTag } from 'naive-ui'
import { computed, nextTick, ref, watch } from 'vue'

import { snapshotsApi } from '@/api/snapshots'
import { getProtocolLabel } from '@/features/llm-config/constants'
import type { MessageSnapshot } from '@/types/models'
import { getErrorMessage } from '@/utils/error'
import { getFinishReasonMeta } from '@/utils/finish-reason'
import { formatDateTime } from '@/utils/format'

/**
 * 快照详情弹窗的受控属性。
 *
 * 父页面只决定是否显示以及查看哪条助手消息；弹窗内部自行请求快照并维护加载、错误状态。
 * 这样聊天页和快照列表页可以复用同一套详情展示，而不用再跳到独立页面。
 */
const props = defineProps<{
  show: boolean
  messageId: string | null
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
}>()

/** 把父组件的 v-model:show 转换为 NModal 需要的双向绑定模型。 */
const visible = computed({
  get: () => props.show,
  set: (value: boolean) => emit('update:show', value),
})

/*
 * 弹窗是纯只读视图：
 * - snapshot 保存后端返回的快照；
 * - isLoading/loadError 驱动弹窗内部加载态和错误态；
 * - 弹窗内没有任何新增、修改或“生成快照”的请求，快照生命周期由后端维护。
 */
const snapshot = ref<MessageSnapshot | null>(null)
const isLoading = ref(false)
const loadError = ref('')
const bodyRef = ref<HTMLElement | null>(null)
// 每次加载递增，用于丢弃快速关闭或切换消息时晚到的旧响应。
let requestToken = 0

/**
 * 模型参数展示名称映射。
 *
 * 后端 model_params 是 JSONB，可能保存 camelCase（新配置）或 snake_case（历史数据）；
 * 这里只负责把常见键翻译成更适合阅读的标签，未知键会原样展示，避免丢数据。
 */
const MODEL_PARAM_LABELS = new Map<string, string>([
  ['temperature', 'Temperature'],
  ['maxTokens', '最大生成 Token'],
  ['max_tokens', '最大生成 Token'],
  ['topP', 'Top P'],
  ['top_p', 'Top P'],
  ['timeoutSeconds', '超时时间（秒）'],
  ['timeout_seconds', '超时时间（秒）'],
])

// 历史协议值可能为空或已下线，统一兜底为“未记录”，保证页面不会因为展示映射报错。
const protocolLabel = computed(() =>
  snapshot.value?.protocol ? getProtocolLabel(snapshot.value.protocol) : '未记录',
)

const finishReasonMeta = computed(() => getFinishReasonMeta(snapshot.value?.finishReason))

/**
 * 根据快照结果计算状态标签。
 *
 * errorCode 代表后端记录了明确异常；其余 finishReason 通过共享工具统一分类，
 * length、content_filter 等非正常结束不再被误标为“生成完成”。
 */
const snapshotStatusType = computed<'success' | 'warning' | 'error'>(() => {
  if (snapshot.value?.errorCode !== null && snapshot.value?.errorCode !== undefined) {
    return 'error'
  }
  if (finishReasonMeta.value.isAbnormal) {
    return finishReasonMeta.value.tone === 'error' ? 'error' : 'warning'
  }
  return 'success'
})

const snapshotStatusLabel = computed(() => {
  if (snapshotStatusType.value === 'error' && snapshot.value?.errorCode != null) {
    return '生成异常'
  }
  if (finishReasonMeta.value.isAbnormal) {
    return finishReasonMeta.value.label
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
  return `${finishReasonMeta.value.label}（${reason}）`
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
 * 按消息 ID 加载快照详情。
 *
 * messageId 是全局唯一键，弹窗不需要 conversationId；后端会通过消息反查所属会话并校验当前用户。
 * 请求开始前清空旧快照，避免快速切换消息时短暂显示上一条记录。
 */
async function loadSnapshot(messageId: string | null): Promise<void> {
  const currentToken = ++requestToken
  snapshot.value = null
  loadError.value = ''
  isLoading.value = true

  if (!messageId) {
    isLoading.value = false
    loadError.value = '缺少消息标识，无法定位消息快照'
    return
  }

  try {
    const result = await snapshotsApi.get(messageId)
    // 弹窗关闭后旧请求不能继续回写状态，避免再次打开时闪现过期数据。
    if (currentToken !== requestToken) {
      return
    }
    snapshot.value = result
    // 切换快照时回到弹窗内容顶部，长提示词不会保留上一条记录的滚动位置。
    await nextTick()
    if (bodyRef.value) {
      bodyRef.value.scrollTop = 0
    }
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

/** 关闭弹窗时让仍在进行的请求失效，父组件负责把 show 设为 false。 */
function closeModal(): void {
  visible.value = false
}

// 只有弹窗可见时才请求详情；关闭时不清空 snapshot，避免关闭动画期间内容突然消失。
watch(
  () => [props.show, props.messageId] as const,
  ([show, messageId]) => {
    if (!show) {
      requestToken += 1
      isLoading.value = false
      return
    }
    void loadSnapshot(messageId)
  },
  { immediate: true },
)
</script>

<template>
  <NModal v-model:show="visible" :mask-closable="true">
    <div
      class="snapshot-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="snapshot-modal-title"
    >
      <header class="snapshot-modal__header">
        <div class="snapshot-modal__heading">
          <p class="snapshot-modal__eyebrow">GENERATION SNAPSHOT</p>
          <h2 id="snapshot-modal-title" class="snapshot-modal__title">消息快照</h2>
          <p class="snapshot-modal__description">
            查看这条助手回复生成时使用的模型、人格、参数和 Token
            用量。后续修改会话配置不会改写这里。
          </p>
        </div>

        <NButton quaternary circle size="large" aria-label="关闭消息快照弹窗" @click="closeModal">
          <template #icon>
            <X :size="19" />
          </template>
        </NButton>
      </header>

      <!-- 弹窗内容区独立滚动；弹窗头尾始终固定，不再依赖页面级滚动。 -->
      <div ref="bodyRef" class="snapshot-modal__body">
        <div v-if="isLoading" class="snapshot-state">
          <NSpin size="medium" />
          <p>正在加载消息快照…</p>
        </div>

        <div v-else-if="loadError" class="snapshot-state snapshot-state--error">
          <span class="snapshot-state__icon"><CircleAlert :size="24" /></span>
          <h2>消息快照加载失败</h2>
          <p>{{ loadError }}</p>
          <div class="snapshot-state__actions">
            <NButton type="primary" secondary @click="loadSnapshot(props.messageId)">
              <template #icon>
                <RefreshCw :size="15" />
              </template>
              重新加载
            </NButton>
            <NButton secondary @click="closeModal">关闭</NButton>
          </div>
        </div>

        <!-- 只有后端快照读取成功后才渲染内容区，前端不补造或修改快照字段。 -->
        <div v-else-if="snapshot" class="snapshot-content">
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

          <NAlert v-if="finishReasonMeta.isAbnormal" type="warning" :show-icon="false">
            <strong>{{ finishReasonMeta.label }}</strong>：{{ finishReasonMeta.description }}
          </NAlert>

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
            本弹窗只展示生成时的安全字段，不包含 API Key、Authorization 或服务端固定系统规则。
          </NAlert>
        </div>
      </div>

      <footer class="snapshot-modal__footer">
        <span>快照由后端在生成过程中自动保存，此处仅提供只读查看。</span>
        <NButton secondary @click="closeModal">关闭</NButton>
      </footer>
    </div>
  </NModal>
</template>

<style scoped lang="scss">
/* 弹窗占满可用视觉空间但限制最大尺寸，内容多时只滚动中间区域。 */
.snapshot-modal {
  display: flex;
  width: min(1040px, calc(100vw - 40px));
  max-height: min(900px, calc(100dvh - 40px));
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgb(221 229 223 / 88%);
  border-radius: 22px;
  background: var(--color-surface-card, #fff);
  box-shadow: 0 28px 90px rgb(15 28 21 / 24%);
}

.snapshot-modal__header {
  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 24px 28px 20px;
  border-bottom: 1px solid var(--color-border-subtle, #dde5df);
  background: var(--color-surface-card, #fff);
}

.snapshot-modal__heading {
  min-width: 0;
}

.snapshot-modal__eyebrow {
  margin: 0 0 5px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.16em;
}

.snapshot-modal__title {
  margin: 0;
  font-size: 25px;
  letter-spacing: -0.03em;
}

.snapshot-modal__description {
  max-width: 700px;
  margin: 8px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 13px;
  line-height: 1.65;
}

.snapshot-modal__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 28px 28px;
  background:
    radial-gradient(circle at 90% 0%, rgb(47 125 91 / 7%), transparent 30%),
    var(--color-surface-page, #f4f7f4);
  overscroll-behavior: contain;
}

.snapshot-content {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.snapshot-modal__footer {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 28px;
  border-top: 1px solid var(--color-border-subtle, #dde5df);
  background: var(--color-surface-card, #fff);
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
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

@media (max-width: 880px) {
  .snapshot-modal {
    width: calc(100vw - 20px);
    max-height: calc(100dvh - 20px);
    border-radius: 18px;
  }

  .snapshot-modal__header {
    padding: 18px 18px 14px;
  }

  .snapshot-modal__title {
    font-size: 22px;
  }

  .snapshot-modal__body {
    padding: 16px;
  }

  .snapshot-modal__footer {
    flex-wrap: wrap;
    padding: 12px 18px;
  }

  .snapshot-hero {
    align-items: flex-start;
    flex-direction: column;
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
  .snapshot-modal__description,
  .snapshot-modal__footer > span {
    display: none;
  }

  .snapshot-modal__footer {
    justify-content: flex-end;
  }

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
