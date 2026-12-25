<script setup lang="ts">
import { NButton, NSpin } from 'naive-ui'
import { nextTick, onMounted, ref, watch } from 'vue'

import ChatMessageItem from '@/features/chat/components/ChatMessageItem.vue'
import type { Message } from '@/types/models'

const props = defineProps<{
  messages: Message[]
  assistantName: string
  userInitial: string
  activeAssistantMessageId: string | null
  isStreaming: boolean
  isLoading: boolean
  isLoadingMore: boolean
  hasMore: boolean
}>()

const emit = defineEmits<{
  retry: [messageId: string]
  /** 将单条消息的“查看快照”事件原样转发给聊天页，由聊天页统一处理路由跳转。 */
  viewSnapshot: [messageId: string]
  loadMore: []
}>()

const bottomAnchor = ref<HTMLElement | null>(null)

async function scrollToBottom(): Promise<void> {
  await nextTick()
  bottomAnchor.value?.scrollIntoView({ block: 'end' })
}

onMounted(() => {
  void scrollToBottom()
})

watch(
  () => [
    props.messages.length,
    props.messages.at(-1)?.content.length ?? 0,
    props.messages.at(-1)?.status,
    props.isLoading,
  ],
  () => {
    void scrollToBottom()
  },
  { flush: 'post' },
)
</script>

<template>
  <div class="message-list">
    <div class="message-list__inner">
      <div v-if="hasMore" class="message-list__more">
        <NButton text size="small" :loading="isLoadingMore" @click="emit('loadMore')">
          加载更早的消息
        </NButton>
      </div>

      <div v-if="isLoading" class="message-list__loading">
        <NSpin size="small" />
        <span>正在加载会话消息…</span>
      </div>

      <template v-else>
        <ChatMessageItem
          v-for="message in messages"
          :key="message.id"
          :message="message"
          :assistant-name="assistantName"
          :user-initial="userInitial"
          :active-streaming="isStreaming && message.id === activeAssistantMessageId"
          @retry="emit('retry', $event)"
          @view-snapshot="emit('viewSnapshot', $event)"
        />
      </template>

      <div ref="bottomAnchor" class="message-list__anchor" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.message-list {
  height: 100%;
  overflow-y: auto;
  scroll-behavior: smooth;
}

.message-list__inner {
  display: flex;
  width: min(100%, 900px);
  min-height: 100%;
  flex-direction: column;
  gap: 24px;
  margin: 0 auto;
  padding: 28px 28px 36px;
}

.message-list__more {
  display: flex;
  justify-content: center;
}

.message-list__loading {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 9px;
  color: var(--color-text-secondary, #64736b);
  font-size: 13px;
}

.message-list__anchor {
  height: 1px;
}

@media (max-width: 720px) {
  .message-list__inner {
    gap: 20px;
    padding: 20px 14px 28px;
  }
}
</style>
