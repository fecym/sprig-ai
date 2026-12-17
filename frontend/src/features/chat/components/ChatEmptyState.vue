<script setup lang="ts">
import { ArrowRight, MessageSquare, Sparkles } from '@lucide/vue'
import { NButton } from 'naive-ui'

withDefaults(
  defineProps<{
    hasConversation: boolean
    assistantName?: string
    personaName?: string
    isCreating?: boolean
  }>(),
  {
    assistantName: '小语',
    personaName: '温暖陪伴型',
    isCreating: false,
  },
)

const emit = defineEmits<{
  selectPrompt: [prompt: string]
  start: []
}>()

const suggestions = [
  '帮我把一个模糊的想法，梳理成清晰的行动方案',
  '为这个主题制定一份循序渐进的学习计划',
  '分析一段文字的核心观点，并指出可以补充的地方',
  '帮我把今天做的事情整理成简洁的周报',
]
</script>

<template>
  <div class="chat-empty">
    <div class="chat-empty__mark" aria-hidden="true">
      <Sparkles :size="24" />
    </div>

    <template v-if="hasConversation">
      <p class="chat-empty__eyebrow">NEW CONVERSATION</p>
      <h1 class="chat-empty__title">今天想聊点什么？</h1>
      <p class="chat-empty__description">
        当前由 <strong>{{ assistantName }}</strong> 以「{{ personaName }}」的方式陪你对话。
        你可以直接输入问题，也可以从下面的示例开始。
      </p>

      <div class="chat-empty__suggestions grid gap-3 md:grid-cols-2">
        <button
          v-for="suggestion in suggestions"
          :key="suggestion"
          type="button"
          class="suggestion-card"
          @click="emit('selectPrompt', suggestion)"
        >
          <span class="suggestion-card__icon"><MessageSquare :size="17" /></span>
          <span class="suggestion-card__text">{{ suggestion }}</span>
          <ArrowRight :size="15" class="suggestion-card__arrow" />
        </button>
      </div>
    </template>

    <template v-else>
      <p class="chat-empty__eyebrow">START A CONVERSATION</p>
      <h1 class="chat-empty__title">开始你的第一段对话</h1>
      <p class="chat-empty__description">
        创建会话后，你可以自由切换模型，并为它单独设置 AI 的自称、称呼和回复语气。
      </p>
      <NButton type="primary" size="large" :loading="isCreating" @click="emit('start')">
        <template #icon>
          <Sparkles :size="17" />
        </template>
        创建新会话
      </NButton>
    </template>
  </div>
</template>

<style scoped lang="scss">
.chat-empty {
  display: flex;
  width: min(100%, 820px);
  min-height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin: 0 auto;
  padding: 44px 28px;
  text-align: center;
}

.chat-empty__mark {
  display: grid;
  width: 58px;
  height: 58px;
  margin-bottom: 20px;
  place-items: center;
  border: 1px solid rgb(47 125 91 / 18%);
  border-radius: 19px;
  background: linear-gradient(145deg, #e7f4ec, #d8ecdf);
  color: var(--color-brand-primary, #2f7d5b);
  box-shadow: 0 10px 28px rgb(47 125 91 / 12%);
}

.chat-empty__eyebrow {
  margin: 0 0 10px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.16em;
}

.chat-empty__title {
  margin: 0;
  font-size: clamp(28px, 4vw, 40px);
  letter-spacing: -0.035em;
}

.chat-empty__description {
  max-width: 580px;
  margin: 14px 0 28px;
  color: var(--color-text-secondary, #64736b);
  font-size: 14px;
  line-height: 1.8;
}

.chat-empty__suggestions {
  width: 100%;
  margin-top: 4px;
}

.suggestion-card {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 15px 14px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: 14px;
  background: var(--color-surface-card, #fff);
  color: var(--color-text-primary, #18231d);
  cursor: pointer;
  text-align: left;
  transition:
    border-color 150ms ease,
    box-shadow 150ms ease,
    transform 150ms ease;
}

.suggestion-card:hover {
  border-color: rgb(47 125 91 / 34%);
  box-shadow: var(--shadow-soft, 0 8px 24px rgb(24 35 29 / 6%));
  transform: translateY(-1px);
}

.suggestion-card__icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: none;
  place-items: center;
  border-radius: 10px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.suggestion-card__text {
  flex: 1;
  font-size: 13px;
  line-height: 1.55;
}

.suggestion-card__arrow {
  flex: none;
  color: var(--color-text-muted, #8a978f);
}

@media (max-width: 720px) {
  .chat-empty {
    padding: 28px 14px;
  }

  .chat-empty__description {
    margin-bottom: 20px;
  }
}
</style>
