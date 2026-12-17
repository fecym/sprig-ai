<script setup lang="ts">
import { Send, Square } from '@lucide/vue'
import { NButton, NInput } from 'naive-ui'
import { computed, ref } from 'vue'

const props = defineProps<{
  isStreaming: boolean
  hasAvailableModel: boolean
  modelLabel?: string | null
}>()

const emit = defineEmits<{
  send: [content: string]
  stop: []
}>()

const draft = ref('')
const maxLength = 20_000

const canSend = computed(
  () => props.hasAvailableModel && !props.isStreaming && draft.value.trim().length > 0,
)

function handleSubmit(): void {
  const content = draft.value.trim()
  if (!content || props.isStreaming || !props.hasAvailableModel) {
    return
  }
  emit('send', content)
  draft.value = ''
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    handleSubmit()
  }
}

const inputProps = computed(() => ({
  'aria-label': '消息输入框',
  onKeydown: handleKeydown,
}))
</script>

<template>
  <div class="chat-composer-wrap">
    <div class="chat-composer" :class="{ 'chat-composer--disabled': !hasAvailableModel }">
      <NInput
        v-model:value="draft"
        type="textarea"
        :autosize="{ minRows: 1, maxRows: 6 }"
        :maxlength="maxLength"
        :disabled="!hasAvailableModel"
        :placeholder="
          hasAvailableModel ? '输入消息，Enter 发送，Shift + Enter 换行' : '请先配置可用的 LLM 模型'
        "
        :input-props="inputProps"
      />

      <div class="chat-composer__actions">
        <NButton
          v-if="isStreaming"
          circle
          secondary
          type="error"
          aria-label="停止生成"
          title="停止生成"
          @click="emit('stop')"
        >
          <template #icon>
            <Square :size="15" fill="currentColor" />
          </template>
        </NButton>
        <NButton
          v-else
          circle
          type="primary"
          :disabled="!canSend"
          aria-label="发送消息"
          title="发送消息"
          @click="handleSubmit"
        >
          <template #icon>
            <Send :size="17" />
          </template>
        </NButton>
      </div>
    </div>

    <div class="chat-composer__footer">
      <span>
        Enter 发送 · Shift + Enter 换行
        <template v-if="modelLabel"> · {{ modelLabel }}</template>
      </span>
      <span>{{ draft.length }} / {{ maxLength }}</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
.chat-composer-wrap {
  flex: none;
  padding: 10px 24px 16px;
  background: linear-gradient(
    180deg,
    rgb(244 247 244 / 0%),
    var(--color-surface-page, #f4f7f4) 20%
  );
}

.chat-composer {
  display: flex;
  width: min(100%, 900px);
  align-items: flex-end;
  gap: 10px;
  margin: 0 auto;
  padding: 10px 10px 10px 14px;
  border: 1px solid var(--color-border-strong, #c9d5cd);
  border-radius: 18px;
  background: var(--color-surface-card, #fff);
  box-shadow: 0 8px 28px rgb(24 35 29 / 8%);
  transition:
    border-color 150ms ease,
    box-shadow 150ms ease;
}

.chat-composer:focus-within {
  border-color: var(--color-brand-primary, #2f7d5b);
  box-shadow:
    0 8px 28px rgb(24 35 29 / 8%),
    0 0 0 3px rgb(47 125 91 / 10%);
}

.chat-composer--disabled {
  background: var(--color-surface-subtle, #eef4ef);
  box-shadow: none;
}

.chat-composer :deep(.n-input) {
  --n-border: 0 solid transparent;
  --n-border-hover: 0 solid transparent;
  --n-border-focus: 0 solid transparent;
  --n-box-shadow-focus: none;
  --n-color: transparent;
  --n-color-focus: transparent;
  background: transparent;
}

.chat-composer :deep(.n-input-wrapper) {
  padding: 0;
}

.chat-composer__actions {
  display: flex;
  flex: none;
  align-items: center;
  padding-bottom: 1px;
}

.chat-composer__footer {
  display: flex;
  width: min(100%, 900px);
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 8px auto 0;
  padding: 0 4px;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

@media (max-width: 720px) {
  .chat-composer-wrap {
    padding: 8px 10px 10px;
  }

  .chat-composer {
    border-radius: 15px;
  }

  .chat-composer__footer span:first-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
