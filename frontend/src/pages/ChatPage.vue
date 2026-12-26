<script setup lang="ts">
import { CircleAlert, Menu, SlidersHorizontal } from '@lucide/vue'
import { NAlert, NButton, NSelect, NSpin } from 'naive-ui'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'

import AISettingsDrawer from '@/features/chat/components/AISettingsDrawer.vue'
import ChatComposer from '@/features/chat/components/ChatComposer.vue'
import ChatEmptyState from '@/features/chat/components/ChatEmptyState.vue'
import ChatMessageList from '@/features/chat/components/ChatMessageList.vue'
import ConversationSidebar from '@/features/chat/components/ConversationSidebar.vue'
import { useChatWorkspace } from '@/features/chat/composables/useChatWorkspace'
import MessageSnapshotModal from '@/features/snapshots/components/MessageSnapshotModal.vue'
import { useSessionStore } from '@/stores/session'
import type { AISettingsInput } from '@/types/models'
import { getInitials } from '@/utils/format'

const router = useRouter()
const sessionStore = useSessionStore()

const {
  conversations,
  conversationTotal,
  hasMoreConversations,
  activeConversation,
  messages,
  nextMessageCursor,
  enabledLLMConfigs,
  personaTemplates,
  aiSettings,
  isInitializing,
  isLoadingMoreConversations,
  isLoadingConversation,
  isLoadingMore,
  isSavingAISettings,
  isStreaming,
  activeAssistantMessageId,
  loadError,
  activeLLMConfig,
  selectedLLMConfigId,
  hasAvailableModel,
  initialize,
  selectConversation,
  startNewConversation,
  loadMoreConversations,
  renameConversation,
  deleteConversation,
  setConversationLLMConfig,
  loadMoreMessages,
  sendMessage,
  stopGeneration,
  retryMessage,
  updateAISettings,
  resetAISettings,
} = useChatWorkspace()

const aiDrawerOpen = ref(false)
const mobileSidebarOpen = ref(false)

// 快照弹窗由聊天页统一托管；消息组件只上报 messageId，不关心接口请求和弹窗状态。
const snapshotModalVisible = ref(false)
const snapshotMessageId = ref<string | null>(null)

const userInitial = computed(() => {
  const user = sessionStore.currentUser
  return getInitials(user?.displayName || user?.username || '我')
})

const assistantName = computed(() => aiSettings.value?.aiName || '小语')

const activePersonaName = computed(() => {
  // 草稿态还没有 conversation_ai_settings，使用系统默认模板名称作为欢迎页展示。
  if (!aiSettings.value) {
    return personaTemplates.value.find((template) => template.isDefault)?.name ?? '默认模板'
  }
  const key = aiSettings.value?.personaKey
  return personaTemplates.value.find((template) => template.key === key)?.name ?? '默认模板'
})

const modelOptions = computed(() =>
  enabledLLMConfigs.value.map((config) => ({
    label: `${config.name} · ${config.model}`,
    value: config.id,
  })),
)

const selectedModelId = computed(() => (hasAvailableModel.value ? selectedLLMConfigId.value : null))

const modelLabel = computed(() => {
  const config = activeLLMConfig.value
  return config ? `${config.name} · ${config.model}` : null
})

function handleCreateConversation(): void {
  mobileSidebarOpen.value = false
  void startNewConversation()
}

function handleSelectConversation(conversationId: string): void {
  mobileSidebarOpen.value = false
  selectConversation(conversationId)
}

function handleRenameConversation(conversationId: string, title: string): void {
  void renameConversation(conversationId, title)
}

function handleDeleteConversation(conversationId: string): void {
  mobileSidebarOpen.value = false
  void deleteConversation(conversationId)
}

function handleModelChange(value: string | null): void {
  void setConversationLLMConfig(value)
}

function handleQuickPrompt(prompt: string): void {
  void sendMessage(prompt)
}

/**
 * 在当前聊天页打开消息快照弹窗。
 *
 * 消息入口只提供 messageId；弹窗组件自己负责只读请求、加载态和异常处理。
 * 这样查看快照不会离开当前会话，也不会打断聊天页的滚动位置和输入状态。
 */
function handleViewSnapshot(messageId: string): void {
  snapshotMessageId.value = messageId
  snapshotModalVisible.value = true
}

async function handleSaveAISettings(payload: AISettingsInput): Promise<void> {
  const saved = await updateAISettings(payload)
  if (saved) {
    aiDrawerOpen.value = false
  }
}

async function goToLLMConfig(): Promise<void> {
  await router.push({ name: 'llm-settings' })
}
</script>

<template>
  <div class="chat-page">
    <aside class="chat-page__sidebar">
      <ConversationSidebar
        :conversations="conversations"
        :active-conversation-id="activeConversation?.id ?? null"
        :total="conversationTotal"
        :loading="isInitializing"
        :loading-more="isLoadingMoreConversations"
        :has-more="hasMoreConversations"
        @select="handleSelectConversation"
        @create="handleCreateConversation"
        @rename="handleRenameConversation"
        @delete="handleDeleteConversation"
        @load-more="loadMoreConversations"
      />
    </aside>

    <div
      v-if="mobileSidebarOpen"
      class="chat-mobile-backdrop"
      @click.self="mobileSidebarOpen = false"
    >
      <div class="chat-mobile-sidebar">
        <ConversationSidebar
          :conversations="conversations"
          :active-conversation-id="activeConversation?.id ?? null"
          :total="conversationTotal"
          :loading="isInitializing"
          :loading-more="isLoadingMoreConversations"
          :has-more="hasMoreConversations"
          show-close
          @select="handleSelectConversation"
          @create="handleCreateConversation"
          @rename="handleRenameConversation"
          @delete="handleDeleteConversation"
          @load-more="loadMoreConversations"
          @close="mobileSidebarOpen = false"
        />
      </div>
    </div>

    <main class="chat-main">
      <div v-if="isInitializing" class="chat-state">
        <NSpin size="medium" />
        <p>正在准备你的聊天空间…</p>
      </div>

      <div v-else-if="loadError && !activeConversation" class="chat-state chat-state--error">
        <span class="chat-state__icon"><CircleAlert :size="24" /></span>
        <h1>聊天空间加载失败</h1>
        <p>{{ loadError }}</p>
        <NButton type="primary" secondary @click="initialize">重新加载</NButton>
      </div>

      <!-- 无会话时也复用同一套聊天框架：右侧直接显示草稿欢迎页和输入框。 -->
      <template v-else>
        <header class="chat-header">
          <div class="chat-header__title-wrap">
            <NButton
              class="chat-header__menu"
              quaternary
              circle
              aria-label="打开会话列表"
              @click="mobileSidebarOpen = true"
            >
              <template #icon>
                <Menu :size="19" />
              </template>
            </NButton>

            <div class="chat-header__title-copy">
              <h1 class="chat-header__title" :title="activeConversation?.title || '新会话'">
                {{ activeConversation?.title || '新会话' }}
              </h1>
              <p class="chat-header__subtitle">
                {{ activeLLMConfig?.model || '尚未选择模型' }}
                <template v-if="activeLLMConfig"> · {{ activeLLMConfig.name }}</template>
              </p>
            </div>
          </div>

          <div class="chat-header__actions">
            <NSelect
              class="chat-header__model-select"
              size="small"
              :value="selectedModelId"
              :options="modelOptions"
              :disabled="enabledLLMConfigs.length === 0"
              placeholder="选择模型"
              @update:value="handleModelChange"
            />
            <NButton
              secondary
              size="small"
              :disabled="!activeConversation"
              :title="activeConversation ? '' : '发送第一条消息后可调整 AI 设置'"
              @click="aiDrawerOpen = true"
            >
              <template #icon>
                <SlidersHorizontal :size="15" />
              </template>
              AI 设置
            </NButton>
          </div>
        </header>

        <div v-if="!hasAvailableModel" class="chat-model-warning">
          <NAlert type="warning" :show-icon="false">
            <div class="flex items-center justify-between gap-3">
              <span>
                {{
                  activeConversation
                    ? '当前会话没有可用的 LLM 配置，配置模型后才能继续发送消息。'
                    : '当前没有可用的 LLM 配置，配置模型后才能开始对话。'
                }}
              </span>
              <NButton size="tiny" secondary type="warning" @click="goToLLMConfig">
                去配置模型
              </NButton>
            </div>
          </NAlert>
        </div>

        <div class="chat-main__body">
          <div v-if="activeConversation && loadError" class="chat-state chat-state--inline">
            <span class="chat-state__icon"><CircleAlert :size="22" /></span>
            <h2>会话消息加载失败</h2>
            <p>{{ loadError }}</p>
            <NButton size="small" type="primary" secondary @click="initialize">重新加载</NButton>
          </div>

          <ChatMessageList
            v-else-if="messages.length > 0"
            :messages="messages"
            :assistant-name="assistantName"
            :user-initial="userInitial"
            :active-assistant-message-id="activeAssistantMessageId"
            :is-streaming="isStreaming"
            :is-loading="isLoadingConversation"
            :is-loading-more="isLoadingMore"
            :has-more="Boolean(nextMessageCursor)"
            @retry="retryMessage"
            @view-snapshot="handleViewSnapshot"
            @load-more="loadMoreMessages"
          />

          <div v-else-if="activeConversation && isLoadingConversation" class="chat-state">
            <NSpin size="small" />
            <p>正在加载消息…</p>
          </div>

          <ChatEmptyState
            v-else
            :assistant-name="assistantName"
            :persona-name="activePersonaName"
            @select-prompt="handleQuickPrompt"
          />
        </div>

        <ChatComposer
          :is-streaming="isStreaming"
          :has-available-model="hasAvailableModel"
          :model-label="modelLabel"
          @send="sendMessage"
          @stop="stopGeneration"
        />
      </template>
    </main>

    <AISettingsDrawer
      v-model:show="aiDrawerOpen"
      :settings="aiSettings"
      :templates="personaTemplates"
      :saving="isSavingAISettings"
      @save="handleSaveAISettings"
      @reset="resetAISettings"
    />

    <!-- 快照详情作为模态层显示，关闭后继续停留在当前聊天上下文。 -->
    <MessageSnapshotModal v-model:show="snapshotModalVisible" :message-id="snapshotMessageId" />
  </div>
</template>

<style scoped lang="scss">
.chat-page {
  display: flex;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.chat-page__sidebar {
  width: var(--chat-sidebar-width, 300px);
  flex: none;
  border-right: 1px solid var(--color-border-subtle, #dde5df);
  background: var(--color-surface-card, #fff);
}

.chat-main {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  background:
    radial-gradient(circle at 50% 0%, rgb(47 125 91 / 5%), transparent 34%),
    var(--color-surface-page, #f4f7f4);
}

.chat-header {
  z-index: 5;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 14px 24px;
  border-bottom: 1px solid var(--color-border-subtle, #dde5df);
  background: rgb(255 255 255 / 76%);
  backdrop-filter: blur(16px);
}

.chat-header__title-wrap {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.chat-header__menu {
  display: none;
  flex: none;
}

.chat-header__title-copy {
  min-width: 0;
}

.chat-header__title {
  margin: 0;
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-header__subtitle {
  margin: 3px 0 0;
  overflow: hidden;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-header__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
}

.chat-header__model-select {
  width: 220px;
}

.chat-model-warning {
  flex: none;
  padding: 10px 24px 0;
}

.chat-main__body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.chat-state {
  display: flex;
  min-height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 11px;
  padding: 32px;
  color: var(--color-text-secondary, #64736b);
  text-align: center;
}

.chat-state h1,
.chat-state h2 {
  margin: 0;
  color: var(--color-text-primary, #18231d);
}

.chat-state p {
  max-width: 460px;
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
}

.chat-state--inline {
  height: 100%;
}

.chat-state__icon {
  display: grid;
  width: 50px;
  height: 50px;
  place-items: center;
  border-radius: 16px;
  background: rgb(196 75 75 / 9%);
  color: var(--color-error, #c44b4b);
}

.chat-mobile-backdrop {
  display: none;
}

@media (max-width: 900px) {
  .chat-page__sidebar {
    display: none;
  }

  .chat-header__menu {
    display: inline-flex;
  }

  .chat-mobile-backdrop {
    position: fixed;
    z-index: 40;
    display: block;
    inset: 0;
    background: rgb(15 28 21 / 36%);
    backdrop-filter: blur(2px);
  }

  .chat-mobile-sidebar {
    width: min(330px, 88vw);
    height: 100%;
    background: var(--color-surface-card, #fff);
    box-shadow: 14px 0 36px rgb(15 28 21 / 18%);
  }
}

@media (max-width: 720px) {
  .chat-header {
    align-items: flex-start;
    flex-wrap: wrap;
    padding: 10px 12px;
  }

  .chat-header__title-wrap {
    width: 100%;
  }

  .chat-header__actions {
    width: 100%;
  }

  .chat-header__model-select {
    min-width: 0;
    flex: 1;
    width: auto;
  }

  .chat-model-warning {
    padding: 8px 10px 0;
  }
}
</style>
