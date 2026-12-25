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
  <!-- 输入框主体和底部工具栏放在同一个圆角容器中，视觉层级更接近 DeepSeek。 -->
  <div class="chat-composer-wrap">
    <div
      class="chat-composer"
      :class="{
        'chat-composer--disabled': !hasAvailableModel,
        'chat-composer--streaming': isStreaming,
      }"
    >
      <NInput
        v-model:value="draft"
        class="chat-composer__input"
        type="textarea"
        :autosize="{ minRows: 1, maxRows: 6 }"
        :maxlength="maxLength"
        :disabled="!hasAvailableModel"
        :placeholder="
          hasAvailableModel ? '输入消息，Enter 发送，Shift + Enter 换行' : '请先配置可用的 LLM 模型'
        "
        :input-props="inputProps"
      />

      <div class="chat-composer__toolbar">
        <div class="chat-composer__hint">
          <span v-if="modelLabel" class="chat-composer__model" :title="modelLabel">
            {{ modelLabel }}
          </span>
        </div>

        <div class="chat-composer__actions">
          <NButton
            v-if="isStreaming"
            class="chat-composer__action-button"
            circle
            type="primary"
            aria-label="停止生成"
            title="停止生成"
            @click="emit('stop')"
          >
            <template #icon>
              <Square :size="14" fill="currentColor" />
            </template>
          </NButton>
          <NButton
            v-else
            class="chat-composer__action-button"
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
    var(--color-surface-page, #f4f7f4) 18%
  );
}

.chat-composer {
  display: flex;
  width: min(100%, 900px);
  flex-direction: column;
  gap: 0;
  margin: 0 auto;
  padding: 0;
  border: 0;
  border-radius: 24px;
  background: var(--color-surface-card, #fff);
  box-shadow:
    0 4px 12px rgb(0 0 0 / 2%),
    0 30px 60px rgb(72 104 178 / 3%),
    0 8px 24px rgb(24 35 29 / 6%);
  transition:
    box-shadow 160ms ease,
    background-color 160ms ease;
}

.chat-composer:focus-within {
  box-shadow:
    0 4px 12px rgb(0 0 0 / 3%),
    0 30px 60px rgb(72 104 178 / 5%),
    0 14px 38px rgb(24 35 29 / 10%);
}

.chat-composer--disabled {
  background: var(--color-surface-subtle, #eef4ef);
  box-shadow: none;
}

.chat-composer__input {
  box-sizing: border-box;
  width: 100%;
  min-height: 60px;
  padding: 12px 12px 0 16px;
}

.chat-composer :deep(.n-input) {
  --n-color: transparent;
  --n-color-focus: transparent;
  --n-padding-left: 0;
  --n-padding-right: 0;
  --n-padding-vertical: 0;
  --n-line-height-textarea: 1.65;
  background: transparent;
}

/* NInput 的真实边框由内部两个绝对定位节点绘制，直接隐藏才能彻底移除默认边框和聚焦边框。 */
.chat-composer :deep(.n-input__border),
.chat-composer :deep(.n-input__state-border) {
  border: 0 !important;
  box-shadow: none !important;
  display: none;
}

.chat-composer :deep(.n-input-wrapper) {
  padding: 0;
}

.chat-composer :deep(.n-input__textarea-el),
.chat-composer :deep(.n-input__textarea-mirror),
.chat-composer :deep(.n-input__placeholder) {
  min-height: 48px;
  padding: 0;
  font-size: 14px;
  line-height: 1.65;
}

.chat-composer :deep(.n-input__textarea-el) {
  color: var(--color-text-primary, #18231d);
  resize: none;
}

.chat-composer :deep(.n-input__placeholder) {
  color: var(--color-text-muted, #8a978f);
}

.chat-composer__toolbar {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 58px;
  padding: 12px;
}

.chat-composer__hint {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  overflow: hidden;
}

.chat-composer__model {
  display: inline-flex;
  height: 34px;
  max-width: 250px;
  align-items: center;
  overflow: hidden;
  padding: 0 12px;
  border-radius: 12px;
  background: #f3f5f4;
  color: var(--color-text-secondary, #4f5d55);
  font-size: 12px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-composer__actions {
  display: flex;
  flex: none;
  align-items: center;
}

.chat-composer__action-button {
  width: 34px;
  height: 34px;
  flex: none;
}

.chat-composer--streaming .chat-composer__model {
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

@media (max-width: 720px) {
  .chat-composer-wrap {
    padding: 8px 10px 10px;
  }

  .chat-composer {
    border-radius: 21px;
  }

  .chat-composer__input {
    min-height: 56px;
    padding: 11px 10px 0 14px;
  }

  .chat-composer :deep(.n-input__textarea-el),
  .chat-composer :deep(.n-input__textarea-mirror),
  .chat-composer :deep(.n-input__placeholder) {
    min-height: 45px;
  }

  .chat-composer__toolbar {
    min-height: 54px;
    padding: 10px;
  }

  .chat-composer__model {
    max-width: 190px;
  }
}
</style>
