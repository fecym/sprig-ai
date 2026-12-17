<script setup lang="ts">
import { MoreHorizontal, MessageSquare, Pencil, Plus, Trash2, X } from '@lucide/vue'
import {
  NButton,
  NCard,
  NDropdown,
  NInput,
  NModal,
  NSpin,
  useDialog,
  type DropdownOption,
} from 'naive-ui'
import { computed, h, ref } from 'vue'

import type { Conversation } from '@/types/models'
import { formatConversationTime } from '@/utils/format'

const props = withDefaults(
  defineProps<{
    conversations: Conversation[]
    activeConversationId: string | null
    loading?: boolean
    showClose?: boolean
  }>(),
  {
    loading: false,
    showClose: false,
  },
)

const emit = defineEmits<{
  select: [conversationId: string]
  create: []
  rename: [conversationId: string, title: string]
  delete: [conversationId: string]
  close: []
}>()

interface ConversationGroup {
  key: string
  label: string
  items: Conversation[]
}

const dialog = useDialog()
const renameVisible = ref(false)
const renameTargetId = ref<string | null>(null)
const renameTitle = ref('')

const menuOptions: DropdownOption[] = [
  {
    label: '重命名',
    key: 'rename',
    icon: () => h(Pencil, { size: 15 }),
  },
  {
    label: '删除会话',
    key: 'delete',
    icon: () => h(Trash2, { size: 15 }),
  },
]

const groups = computed<ConversationGroup[]>(() => {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000
  const buckets: ConversationGroup[] = [
    { key: 'today', label: '今天', items: [] },
    { key: 'week', label: '最近 7 天', items: [] },
    { key: 'earlier', label: '更早', items: [] },
  ]

  for (const conversation of props.conversations) {
    const timestamp = new Date(conversation.last_message_at).getTime()
    if (timestamp >= startOfToday) {
      buckets[0].items.push(conversation)
    } else if (timestamp >= sevenDaysAgo) {
      buckets[1].items.push(conversation)
    } else {
      buckets[2].items.push(conversation)
    }
  }

  return buckets.filter((group) => group.items.length > 0)
})

function openRename(conversation: Conversation): void {
  renameTargetId.value = conversation.id
  renameTitle.value = conversation.title
  renameVisible.value = true
}

function confirmDelete(conversation: Conversation): void {
  dialog.warning({
    title: '删除会话',
    content: `确定删除「${conversation.title}」吗？该会话下的全部消息和 AI 设置将无法恢复。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () => {
      emit('delete', conversation.id)
    },
  })
}

function handleMenuSelect(key: string, conversation: Conversation): void {
  if (key === 'rename') {
    openRename(conversation)
  } else if (key === 'delete') {
    confirmDelete(conversation)
  }
}

function submitRename(): void {
  const id = renameTargetId.value
  const title = renameTitle.value.trim()
  if (!id || !title) {
    return
  }
  emit('rename', id, title)
  renameVisible.value = false
}
</script>

<template>
  <aside class="conversation-sidebar">
    <header class="conversation-sidebar__header">
      <div>
        <p class="conversation-sidebar__eyebrow">CONVERSATIONS</p>
        <h2 class="conversation-sidebar__title">会话</h2>
      </div>

      <div class="flex items-center gap-2">
        <NButton
          circle
          type="primary"
          size="small"
          aria-label="新建会话"
          title="新建会话"
          @click="emit('create')"
        >
          <template #icon>
            <Plus :size="17" />
          </template>
        </NButton>
        <NButton
          v-if="showClose"
          quaternary
          circle
          size="small"
          aria-label="关闭会话列表"
          @click="emit('close')"
        >
          <template #icon>
            <X :size="17" />
          </template>
        </NButton>
      </div>
    </header>

    <div class="conversation-sidebar__body">
      <div v-if="loading" class="conversation-sidebar__loading">
        <NSpin size="small" />
        <span>正在加载会话…</span>
      </div>

      <div v-else-if="conversations.length === 0" class="conversation-sidebar__empty">
        <span class="conversation-sidebar__empty-icon">
          <MessageSquare :size="22" />
        </span>
        <p>还没有会话</p>
        <span>创建一个新会话，开始你的第一段对话。</span>
        <NButton size="small" type="primary" secondary @click="emit('create')">
          <template #icon>
            <Plus :size="15" />
          </template>
          新建会话
        </NButton>
      </div>

      <div v-else class="conversation-groups">
        <section v-for="group in groups" :key="group.key" class="conversation-group">
          <p class="conversation-group__label">{{ group.label }}</p>

          <div class="conversation-group__items">
            <div
              v-for="conversation in group.items"
              :key="conversation.id"
              class="conversation-item"
              :class="{
                'conversation-item--active': conversation.id === activeConversationId,
              }"
            >
              <button
                type="button"
                class="conversation-item__main"
                @click="emit('select', conversation.id)"
              >
                <span class="conversation-item__title">{{ conversation.title }}</span>
                <span class="conversation-item__preview">
                  {{ conversation.last_message_preview || '还没有消息' }}
                </span>
                <span class="conversation-item__meta">
                  {{ formatConversationTime(conversation.last_message_at) }}
                  <template v-if="conversation.llm_config_name">
                    · {{ conversation.llm_config_name }}
                  </template>
                </span>
              </button>

              <NDropdown
                trigger="click"
                placement="bottom-end"
                :options="menuOptions"
                @select="(key: string) => handleMenuSelect(key, conversation)"
              >
                <button
                  type="button"
                  class="conversation-item__more"
                  aria-label="会话操作"
                  title="会话操作"
                  @click.stop
                >
                  <MoreHorizontal :size="16" />
                </button>
              </NDropdown>
            </div>
          </div>
        </section>
      </div>
    </div>

    <NModal v-model:show="renameVisible" :mask-closable="true">
      <NCard
        class="rename-modal"
        title="重命名会话"
        :bordered="false"
        role="dialog"
        aria-modal="true"
      >
        <NInput
          v-model:value="renameTitle"
          maxlength="100"
          show-count
          placeholder="输入会话标题"
          autofocus
          @keyup.enter="submitRename"
        />
        <template #footer>
          <div class="flex justify-end gap-2">
            <NButton @click="renameVisible = false">取消</NButton>
            <NButton type="primary" :disabled="!renameTitle.trim()" @click="submitRename">
              保存
            </NButton>
          </div>
        </template>
      </NCard>
    </NModal>
  </aside>
</template>

<style scoped lang="scss">
.conversation-sidebar {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  background: var(--color-surface-card, #fff);
}

.conversation-sidebar__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 20px 18px 14px;
}

.conversation-sidebar__eyebrow {
  margin: 0 0 4px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.14em;
}

.conversation-sidebar__title {
  margin: 0;
  font-size: 20px;
  letter-spacing: -0.02em;
}

.conversation-sidebar__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 10px 18px;
}

.conversation-sidebar__loading,
.conversation-sidebar__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary, #64736b);
  font-size: 12px;
}

.conversation-sidebar__loading {
  gap: 8px;
  padding: 40px 0;
}

.conversation-sidebar__empty {
  flex-direction: column;
  gap: 8px;
  padding: 50px 20px;
  text-align: center;
}

.conversation-sidebar__empty p {
  margin: 8px 0 0;
  color: var(--color-text-primary, #18231d);
  font-size: 14px;
  font-weight: 650;
}

.conversation-sidebar__empty span:not(.conversation-sidebar__empty-icon) {
  max-width: 210px;
  line-height: 1.6;
}

.conversation-sidebar__empty-icon {
  display: grid;
  width: 48px;
  height: 48px;
  place-items: center;
  border-radius: 15px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.conversation-groups {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.conversation-group__label {
  margin: 0 0 6px;
  padding: 0 8px;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.conversation-group__items {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.conversation-item {
  position: relative;
  display: flex;
  align-items: stretch;
  border-radius: 12px;
  transition: background-color 140ms ease;
}

.conversation-item:hover {
  background: var(--color-surface-subtle, #eef4ef);
}

.conversation-item--active {
  background: var(--color-brand-soft, #e5f2eb);
}

.conversation-item__main {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  padding: 10px 36px 10px 10px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.conversation-item__title {
  overflow: hidden;
  color: var(--color-text-primary, #18231d);
  font-size: 13px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-item__preview {
  overflow: hidden;
  color: var(--color-text-secondary, #64736b);
  font-size: 11px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-item__meta {
  overflow: hidden;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-item--active .conversation-item__title {
  color: var(--color-brand-primary, #2f7d5b);
}

.conversation-item__more {
  position: absolute;
  top: 8px;
  right: 7px;
  display: inline-grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text-muted, #8a978f);
  cursor: pointer;
  opacity: 0;
  transition:
    opacity 140ms ease,
    background-color 140ms ease;
}

.conversation-item:hover .conversation-item__more,
.conversation-item:focus-within .conversation-item__more,
.conversation-item--active .conversation-item__more {
  opacity: 1;
}

.conversation-item__more:hover {
  background: rgb(24 35 29 / 7%);
  color: var(--color-text-primary, #18231d);
}

.rename-modal {
  width: min(440px, calc(100vw - 32px));
  border-radius: var(--radius-lg, 18px);
}

@media (hover: none) {
  .conversation-item__more {
    opacity: 1;
  }
}
</style>
