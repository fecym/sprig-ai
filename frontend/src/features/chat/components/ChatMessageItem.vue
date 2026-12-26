<script setup lang="ts">
import { Check, CircleAlert, Copy, Info, RefreshCw, Sparkles, UserRound } from '@lucide/vue'
import { NButton, NSpin, NTooltip } from 'naive-ui'
import { computed, ref } from 'vue'

import { renderMarkdown } from '@/features/chat/markdown'
import type { Message } from '@/types/models'
import { getFinishReasonMeta } from '@/utils/finish-reason'
import { formatMessageTime } from '@/utils/format'

const props = defineProps<{
  message: Message
  assistantName: string
  activeStreaming: boolean
  userInitial: string
}>()

const emit = defineEmits<{
  retry: [messageId: string]
  /**
   * 请求查看当前助手消息的快照。
   *
   * 消息项只上报 messageId，不直接依赖 router，也不请求快照接口；
   * 弹窗打开和按消息 ID 查询由聊天页与快照弹窗分别负责，避免消息组件承担接口职责。
   */
  viewSnapshot: [messageId: string]
}>()

const copied = ref(false)

const isAssistant = computed(() => props.message.role === 'assistant')
const isStreaming = computed(
  () => props.activeStreaming && ['pending', 'streaming'].includes(props.message.status),
)
const renderedAssistantContent = computed(() =>
  isAssistant.value ? renderMarkdown(props.message.content) : '',
)
const assistantLabel = computed(
  () => props.message.metadata.aiSettingsSnapshot?.aiName || props.assistantName || 'Sprig AI',
)
const modelLabel = computed(
  () => props.message.metadata.llmConfigName || props.message.metadata.model || '',
)
const messageTime = computed(() =>
  formatMessageTime(props.message.completedAt ?? props.message.createdAt),
)
const canRetry = computed(
  () =>
    !props.activeStreaming && ['failed', 'canceled', 'interrupted'].includes(props.message.status),
)
const hasAssistantContent = computed(() => props.message.content.trim().length > 0)
const finishReasonMeta = computed(() => getFinishReasonMeta(props.message.metadata.finishReason))
const isAbnormalCompleted = computed(
  () =>
    isAssistant.value && props.message.status === 'completed' && finishReasonMeta.value.isAbnormal,
)

interface EmptyAssistantResult {
  tone: 'warning' | 'error'
  title: string
  description: string
}

/**
 * 助手消息已经进入终态但没有正文时，给出明确原因，避免气泡里只剩一块空白。
 *
 * 正常结束但内容为空、长度截断、内容过滤和中断都会进入这里；
 * 如果用户消息没有正文，则不会走到该分支。
 */
const emptyAssistantResult = computed<EmptyAssistantResult | null>(() => {
  if (!isAssistant.value || isStreaming.value || hasAssistantContent.value) {
    return null
  }

  if (props.message.status === 'failed') {
    return {
      tone: 'error',
      title: '回复生成失败',
      description: '模型在返回正文前就失败了，可以稍后重试或查看快照排查。',
    }
  }

  if (props.message.status === 'canceled') {
    return {
      tone: 'warning',
      title: '未生成正文',
      description: '本次生成在返回正文前被主动停止。',
    }
  }

  if (props.message.status === 'interrupted') {
    return {
      tone: 'warning',
      title: '未生成正文',
      description: '生成在返回正文前被中断，可以重新尝试。',
    }
  }

  if (props.message.status === 'pending' || props.message.status === 'streaming') {
    return {
      tone: 'warning',
      title: '生成状态异常',
      description: '消息仍停留在生成中状态，但没有可展示的正文，可以刷新会话后重试。',
    }
  }

  if (finishReasonMeta.value.isAbnormal) {
    return {
      tone: 'warning',
      title: finishReasonMeta.value.label,
      description: finishReasonMeta.value.description,
    }
  }

  return {
    tone: 'warning',
    title: '模型未返回正文',
    description: '本次生成已经结束，但响应内容为空，可以查看快照排查原因。',
  }
})

// 有部分正文但结束原因异常时，在正文下面补一条截断/过滤提示，而不是只展示半截回答。
const showFinishNotice = computed(
  () => isAssistant.value && hasAssistantContent.value && isAbnormalCompleted.value,
)
/**
 * 是否展示“查看快照”入口。
 *
 * 快照由后端在生成过程中创建和维护，前端只决定何时允许查看：
 * - 只允许助手消息查看，用户消息没有对应快照；
 * - pending/streaming 仍处于生成中，不展示入口，避免进入页面后读到尚未写入完整的记录；
 * - completed/failed/canceled/interrupted 都已经进入终态，后端应已有对应快照，允许查看。
 */
const canViewSnapshot = computed(
  () =>
    isAssistant.value &&
    !props.activeStreaming &&
    !['pending', 'streaming'].includes(props.message.status),
)
const statusText = computed(() => {
  if (props.message.status === 'failed') {
    return props.message.metadata.errorMessage || '回复生成失败，请稍后重试'
  }
  if (props.message.status === 'interrupted') {
    return props.message.metadata.errorMessage || '生成已中断，可以重新尝试'
  }
  if (props.message.status === 'canceled') {
    return '已停止生成'
  }
  return ''
})

async function copyContent(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.message.content)
    copied.value = true
    window.setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    copied.value = false
  }
}
</script>

<template>
  <article
    class="chat-message"
    :class="[
      isAssistant ? 'chat-message--assistant' : 'chat-message--user',
      {
        'chat-message--error': message.status === 'failed',
        'chat-message--warning': isAbnormalCompleted,
      },
    ]"
  >
    <div class="chat-message__avatar" aria-hidden="true">
      <template v-if="isAssistant">
        <Sparkles :size="17" />
      </template>
      <template v-else>
        <span v-if="userInitial">{{ userInitial }}</span>
        <UserRound v-else :size="16" />
      </template>
    </div>

    <div class="chat-message__body">
      <div class="chat-message__heading">
        <span class="chat-message__author">{{ isAssistant ? assistantLabel : '你' }}</span>
        <span v-if="messageTime" class="chat-message__time">{{ messageTime }}</span>
        <!--
          查看入口直接放在助手消息头部，避免被模型名、token 等底部信息淹没。
          快照由后端维护，这里只上报消息 ID 打开弹窗，不发起任何创建快照的请求。
        -->
        <button
          v-if="canViewSnapshot"
          type="button"
          class="chat-message__snapshot-link"
          title="查看这条助手消息的快照记录"
          @click="emit('viewSnapshot', message.id)"
        >
          <Info :size="13" />
          <span>查看快照</span>
        </button>
      </div>

      <div class="chat-message__bubble">
        <template v-if="isAssistant">
          <div
            v-if="hasAssistantContent"
            class="chat-message__markdown"
            v-html="renderedAssistantContent"
          />
          <div
            v-else-if="emptyAssistantResult"
            class="chat-message__empty-result"
            :class="`chat-message__empty-result--${emptyAssistantResult.tone}`"
          >
            <CircleAlert :size="18" />
            <div>
              <strong>{{ emptyAssistantResult.title }}</strong>
              <p>{{ emptyAssistantResult.description }}</p>
            </div>
          </div>

          <div v-if="showFinishNotice" class="chat-message__finish-notice">
            <CircleAlert :size="15" />
            <span>{{ finishReasonMeta.description }}</span>
          </div>
        </template>
        <p v-else class="chat-message__text">{{ message.content }}</p>

        <span
          v-if="isStreaming && message.content"
          class="chat-message__stream-caret"
          aria-hidden="true"
        />
        <div v-if="isStreaming && !message.content" class="chat-message__thinking">
          <NSpin size="small" />
          <span>正在思考并组织回复…</span>
        </div>
      </div>

      <div v-if="isAssistant && message.status === 'completed'" class="chat-message__footer">
        <span v-if="modelLabel">{{ modelLabel }}</span>
        <span v-if="message.metadata.usage?.totalTokens">
          {{ message.metadata.usage.totalTokens }} tokens
        </span>
        <NTooltip v-if="hasAssistantContent" trigger="hover">
          <template #trigger>
            <button
              type="button"
              class="chat-message__icon-button"
              :aria-label="copied ? '已复制' : '复制回复'"
              @click="copyContent"
            >
              <Check v-if="copied" :size="14" />
              <Copy v-else :size="14" />
            </button>
          </template>
          {{ copied ? '已复制' : '复制回复' }}
        </NTooltip>
      </div>

      <div v-if="message.status !== 'completed'" class="chat-message__status">
        <span class="chat-message__status-text">
          <CircleAlert v-if="message.status === 'failed'" :size="14" />
          {{ statusText }}
        </span>
        <NButton
          v-if="canRetry"
          size="tiny"
          secondary
          type="primary"
          @click="emit('retry', message.id)"
        >
          <template #icon>
            <RefreshCw :size="13" />
          </template>
          重试
        </NButton>
      </div>
    </div>
  </article>
</template>

<style scoped lang="scss">
.chat-message {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
}

.chat-message--user {
  flex-direction: row-reverse;
}

.chat-message__avatar {
  display: grid;
  width: 34px;
  height: 34px;
  flex: none;
  place-items: center;
  border-radius: 12px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 12px;
  font-weight: 700;
}

.chat-message--user .chat-message__avatar {
  background: #243f33;
  color: #fff;
}

.chat-message__body {
  display: flex;
  min-width: 0;
  max-width: min(82%, 760px);
  flex-direction: column;
  gap: 6px;
}

.chat-message--user .chat-message__body {
  align-items: flex-end;
}

.chat-message__heading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 3px;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
}

.chat-message__author {
  color: var(--color-text-secondary, #64736b);
  font-weight: 650;
}

.chat-message__bubble {
  position: relative;
  padding: 14px 17px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: 18px 18px 18px 5px;
  background: var(--color-surface-card, #fff);
  box-shadow: 0 5px 18px rgb(24 35 29 / 4%);
  color: var(--color-text-primary, #18231d);
  font-size: 14px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.chat-message--user .chat-message__bubble {
  border-color: transparent;
  border-radius: 18px 18px 5px 18px;
  background: var(--color-user-bubble, #dff1e7);
  box-shadow: none;
}

.chat-message--error .chat-message__bubble {
  border-color: rgb(196 75 75 / 32%);
  background: rgb(196 75 75 / 4%);
}

.chat-message--warning .chat-message__bubble {
  border-color: rgb(184 119 33 / 28%);
  background: rgb(184 119 33 / 4%);
}

.chat-message__text {
  margin: 0;
  white-space: pre-wrap;
}

/* 终态消息没有正文时用结构化提示占位，避免用户只看到一块空白气泡。 */
.chat-message__empty-result {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  color: var(--color-text-secondary, #64736b);
}

.chat-message__empty-result > svg {
  flex: none;
  margin-top: 2px;
  color: var(--color-warning, #b87721);
}

.chat-message__empty-result--error > svg {
  color: var(--color-error, #c44b4b);
}

.chat-message__empty-result strong {
  display: block;
  color: var(--color-text-primary, #18231d);
  font-size: 13px;
}

.chat-message__empty-result p {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.65;
}

/* 有部分正文但未能正常结束时，提示放在正文之后，避免把半截回答伪装成完整结果。 */
.chat-message__finish-notice {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed rgb(184 119 33 / 35%);
  color: var(--color-warning, #b87721);
  font-size: 12px;
  line-height: 1.65;
}

.chat-message__finish-notice svg {
  flex: none;
  margin-top: 2px;
}

.chat-message__markdown {
  min-width: 0;
}

.chat-message__markdown :deep(p) {
  margin: 0 0 0.8em;
}

.chat-message__markdown :deep(p:last-child) {
  margin-bottom: 0;
}

.chat-message__markdown :deep(h1),
.chat-message__markdown :deep(h2),
.chat-message__markdown :deep(h3),
.chat-message__markdown :deep(h4) {
  margin: 1.15em 0 0.55em;
  color: var(--color-text-primary, #18231d);
  font-weight: 700;
  line-height: 1.35;
}

.chat-message__markdown :deep(h1:first-child),
.chat-message__markdown :deep(h2:first-child),
.chat-message__markdown :deep(h3:first-child) {
  margin-top: 0;
}

.chat-message__markdown :deep(ul),
.chat-message__markdown :deep(ol) {
  margin: 0.5em 0 0.85em;
  padding-left: 1.45em;
}

.chat-message__markdown :deep(li) {
  margin: 0.3em 0;
}

.chat-message__markdown :deep(blockquote) {
  margin: 0.8em 0;
  padding: 8px 12px;
  border-left: 3px solid var(--color-brand-primary, #2f7d5b);
  border-radius: 0 8px 8px 0;
  background: var(--color-surface-subtle, #eef4ef);
  color: var(--color-text-secondary, #64736b);
}

.chat-message__markdown :deep(blockquote p) {
  margin: 0;
}

.chat-message__markdown :deep(code) {
  padding: 2px 5px;
  border-radius: 5px;
  background: var(--color-surface-subtle, #eef4ef);
  font-family: var(--font-mono, monospace);
  font-size: 0.9em;
}

.chat-message__markdown :deep(pre) {
  margin: 0.85em 0;
  padding: 13px 15px;
  overflow-x: auto;
  border-radius: 11px;
  background: #1e2b24;
  color: #e7f2eb;
}

.chat-message__markdown :deep(pre code) {
  padding: 0;
  background: transparent;
  color: inherit;
}

.chat-message__markdown :deep(a) {
  color: var(--color-brand-primary, #2f7d5b);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.chat-message__markdown :deep(hr) {
  margin: 1.1em 0;
  border: 0;
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

.chat-message__markdown :deep(table) {
  width: 100%;
  margin: 0.85em 0;
  border-collapse: collapse;
  font-size: 13px;
}

.chat-message__markdown :deep(th),
.chat-message__markdown :deep(td) {
  padding: 7px 9px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  text-align: left;
}

.chat-message__markdown :deep(th) {
  background: var(--color-surface-subtle, #eef4ef);
}

.chat-message__thinking {
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--color-text-secondary, #64736b);
  font-size: 13px;
}

.chat-message__stream-caret {
  display: inline-block;
  width: 2px;
  height: 1.15em;
  margin-left: 4px;
  border-radius: 2px;
  background: var(--color-brand-primary, #2f7d5b);
  vertical-align: -0.2em;
  animation: caret-blink 850ms steps(1) infinite;
}

.chat-message__footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 3px;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
}

.chat-message__icon-button {
  display: inline-grid;
  width: 24px;
  height: 24px;
  place-items: center;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--color-text-muted, #8a978f);
  cursor: pointer;
}

.chat-message__icon-button:hover {
  background: var(--color-surface-subtle, #eef4ef);
  color: var(--color-text-primary, #18231d);
}

.chat-message__snapshot-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  padding: 2px 8px;
  border: 1px solid rgb(47 125 91 / 18%);
  border-radius: 999px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease,
    color 150ms ease;
}

.chat-message__snapshot-link:hover {
  border-color: rgb(47 125 91 / 34%);
  background: #d8ecdf;
  color: var(--color-brand-primary-pressed, #1f523d);
}

.chat-message__status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 3px;
  color: var(--color-text-secondary, #64736b);
  font-size: 12px;
}

.chat-message--error .chat-message__status {
  color: var(--color-error, #c44b4b);
}

.chat-message__status-text {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

@keyframes caret-blink {
  0%,
  45% {
    opacity: 1;
  }

  46%,
  100% {
    opacity: 0;
  }
}

@media (max-width: 720px) {
  .chat-message__body {
    max-width: calc(100% - 42px);
  }

  .chat-message__avatar {
    width: 30px;
    height: 30px;
    border-radius: 10px;
  }

  .chat-message__bubble {
    padding: 12px 14px;
    font-size: 13.5px;
  }
}
</style>
