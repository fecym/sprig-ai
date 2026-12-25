<script setup lang="ts">
import { Check, CircleAlert, Copy, Info, RefreshCw, Sparkles, UserRound } from '@lucide/vue'
import { NButton, NSpin, NTooltip } from 'naive-ui'
import { computed, ref } from 'vue'

import { renderMarkdown } from '@/features/chat/markdown'
import type { Message } from '@/types/models'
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
   * 跳转和按会话/消息 ID 查询由聊天页与快照页分别负责，避免组件承担导航和接口职责。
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
      { 'chat-message--error': message.status === 'failed' },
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
          快照由后端维护，这里只触发路由跳转，不发起任何创建快照的请求。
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
        <div v-if="isAssistant" class="chat-message__markdown" v-html="renderedAssistantContent" />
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
        <NTooltip trigger="hover">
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

.chat-message__text {
  margin: 0;
  white-space: pre-wrap;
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
