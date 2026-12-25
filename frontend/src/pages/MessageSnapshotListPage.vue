<script setup lang="ts">
import {
  CircleAlert,
  Clock3,
  Eye,
  Gauge,
  History,
  RefreshCw,
  Server,
  Sparkles,
  UserRound,
} from '@lucide/vue'
import { NButton, NSpin, NTag, useMessage } from 'naive-ui'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { snapshotsApi } from '@/api/snapshots'
import { getProtocolLabel } from '@/features/llm-config/constants'
import type { MessageSnapshotListItem } from '@/types/models'
import { getErrorMessage } from '@/utils/error'
import { formatDateTime } from '@/utils/format'

type SnapshotTagType = 'success' | 'warning' | 'error' | 'info'

interface SnapshotStatusMeta {
  type: SnapshotTagType
  label: string
}

/** 每次加载 20 条；具体分页游标由后端返回，前端不解析游标含义。 */
const PAGE_SIZE = 20

const router = useRouter()
const toast = useMessage()

/**
 * 快照列表属于页面级数据，只保存在当前页面，不进入 Pinia。
 *
 * snapshots 保存后端返回的列表项；nextCursor 用于“加载更多”；
 * isLoading/loadError 控制首次加载，isLoadingMore 只控制分页按钮状态。
 */
const snapshots = ref<MessageSnapshotListItem[]>([])
const nextCursor = ref<string | null>(null)
const isLoading = ref(true)
const isLoadingMore = ref(false)
const loadError = ref('')

// 防止用户快速点击刷新/加载更多时，较慢的旧请求覆盖较新的列表结果。
let requestToken = 0

/**
 * 把快照结果换算为列表标签。
 *
 * 列表项同时包含快照结果字段和消息当前状态，优先使用更明确的错误码/消息状态：
 * - 有错误码或消息失败：生成异常；
 * - 消息被取消或 finishReason=canceled：已停止；
 * - 消息中断：已中断；
 * - 消息仍在 pending/streaming：生成中；
 * - 其余有快照的终态：生成完成。
 */
function resolveSnapshotStatus(item: MessageSnapshotListItem): SnapshotStatusMeta {
  if (item.errorCode !== null || item.messageStatus === 'failed') {
    return { type: 'error', label: '生成异常' }
  }
  if (item.messageStatus === 'canceled' || item.finishReason === 'canceled') {
    return { type: 'warning', label: '已停止' }
  }
  if (item.messageStatus === 'interrupted') {
    return { type: 'warning', label: '已中断' }
  }
  if (item.messageStatus === 'pending' || item.messageStatus === 'streaming') {
    return { type: 'info', label: '生成中' }
  }
  return { type: 'success', label: '生成完成' }
}

/** 模板直接消费的展示行，避免在模板里反复计算状态和协议映射。 */
const snapshotRows = computed(() =>
  snapshots.value.map((snapshot) => ({
    snapshot: snapshot,
    status: resolveSnapshotStatus(snapshot),
    protocolLabel: snapshot.protocol ? getProtocolLabel(snapshot.protocol) : '未记录协议',
  })),
)

/** 将人格和称呼拼成一行摘要；缺失时回退到模板 key 或“未记录”。 */
function formatPersona(item: MessageSnapshotListItem): string {
  if (item.aiName && item.userAlias) {
    return `${item.aiName} · 对用户称呼：${item.userAlias}`
  }
  return item.aiName || item.userAlias || item.personaKey || '未记录'
}

/** 列表只展示正文摘要；完整消息仍属于聊天页，不在快照列表中重复加载。 */
function formatMessagePreview(item: MessageSnapshotListItem): string {
  const preview = item.messagePreview.trim()
  return preview || '这条消息暂时没有可展示的正文内容'
}

/** Token 用量使用本地化数字，便于快速区分短回复和长上下文生成。 */
function formatTokenCount(value: number): string {
  return value.toLocaleString('zh-CN')
}

/**
 * 加载快照列表。
 *
 * @param options.append 为 true 时把下一页追加到当前列表，否则替换为首页结果。
 * @param options.cursor 加载更多时传入上一页返回的 nextCursor。
 */
async function loadSnapshots(
  options: { append?: boolean; cursor?: string | null } = {},
): Promise<void> {
  const append = options.append === true
  const cursor = append ? options.cursor : null

  // 没有游标或已有分页请求时直接返回，避免重复请求同一页数据。
  if (append && (!cursor || isLoadingMore.value)) {
    return
  }
  if (!append && isLoading.value && snapshots.value.length > 0) {
    return
  }

  const currentToken = ++requestToken
  if (append) {
    isLoadingMore.value = true
  } else {
    isLoading.value = true
    loadError.value = ''
  }

  try {
    const response = await snapshotsApi.list({ cursor: cursor, limit: PAGE_SIZE })
    // 只有最后一次请求可以写入页面，避免旧响应覆盖新结果。
    if (currentToken !== requestToken) {
      return
    }
    snapshots.value = append ? [...snapshots.value, ...response.items] : response.items
    nextCursor.value = response.nextCursor
  } catch (error) {
    if (currentToken !== requestToken) {
      return
    }
    if (append) {
      // 加载更多失败时保留当前列表，只提示本次分页失败。
      toast.error(getErrorMessage(error, '加载更多快照失败'))
    } else {
      snapshots.value = []
      nextCursor.value = null
      loadError.value = getErrorMessage(error, '加载快照列表失败')
    }
  } finally {
    if (currentToken === requestToken) {
      isLoading.value = false
      isLoadingMore.value = false
    }
  }
}

/** 刷新按钮始终按首页重新请求，丢弃旧游标。 */
function refreshSnapshots(): void {
  void loadSnapshots()
}

/** 使用当前 nextCursor 请求下一页并追加，保持已加载列表不丢失。 */
function loadMoreSnapshots(): void {
  void loadSnapshots({ append: true, cursor: nextCursor.value })
}

/** 进入既有快照详情页；路由参数使用列表项关联出的会话 ID 和消息 ID。 */
async function viewSnapshotDetail(item: MessageSnapshotListItem): Promise<void> {
  await router.push({
    name: 'message-snapshot',
    params: {
      conversationId: item.conversationId,
      messageId: item.messageId,
    },
  })
}

/** 空列表时提供去聊天页的入口，用户产生新回复后即可回来查看快照。 */
async function goToChat(): Promise<void> {
  await router.push({ name: 'chat' })
}

onMounted(() => {
  void loadSnapshots()
})
</script>

<template>
  <div class="snapshot-list-page">
    <div class="snapshot-list-page__inner">
      <header class="snapshot-list-header">
        <div>
          <p class="snapshot-list-header__eyebrow">SNAPSHOT ARCHIVE</p>
          <h1 class="snapshot-list-header__title">查看快照</h1>
          <p class="snapshot-list-header__description">
            集中查看历史助手回复的快照记录。每条记录都由后端在生成过程中保存，可继续进入详情查看模型、人格和
            Token 用量。
          </p>
        </div>

        <NButton secondary size="large" :loading="isLoading" @click="refreshSnapshots">
          <template #icon>
            <RefreshCw :size="16" />
          </template>
          刷新列表
        </NButton>
      </header>

      <div v-if="isLoading && snapshots.length === 0" class="snapshot-list-state">
        <NSpin size="medium" />
        <p>正在加载快照列表…</p>
      </div>

      <div
        v-else-if="loadError && snapshots.length === 0"
        class="snapshot-list-state snapshot-list-state--error"
      >
        <span class="snapshot-list-state__icon"><CircleAlert :size="24" /></span>
        <h2>快照列表加载失败</h2>
        <p>{{ loadError }}</p>
        <NButton type="primary" secondary @click="refreshSnapshots">重新加载</NButton>
      </div>

      <div v-else-if="snapshotRows.length === 0" class="snapshot-list-state">
        <span class="snapshot-list-state__icon snapshot-list-state__icon--empty">
          <History :size="25" />
        </span>
        <h2>还没有快照记录</h2>
        <p>当助手回复开始生成后，后端会自动保存快照。去聊天页发送一条消息后再回来查看。</p>
        <NButton type="primary" secondary @click="goToChat">去聊天</NButton>
      </div>

      <template v-else>
        <div class="snapshot-list">
          <article v-for="row in snapshotRows" :key="row.snapshot.id" class="snapshot-list-card">
            <div class="snapshot-list-card__main">
              <header class="snapshot-list-card__header">
                <div class="snapshot-list-card__identity">
                  <span class="snapshot-list-card__icon"><Sparkles :size="18" /></span>
                  <div class="snapshot-list-card__title-wrap">
                    <h2>
                      {{ row.snapshot.llmConfigName || row.snapshot.model || '未知模型配置' }}
                    </h2>
                    <p>
                      <Server :size="13" />
                      {{ row.snapshot.model || '未记录模型' }} · {{ row.protocolLabel }}
                    </p>
                  </div>
                </div>
                <NTag :type="row.status.type" size="small" :bordered="false">
                  {{ row.status.label }}
                </NTag>
              </header>

              <div class="snapshot-list-card__conversation">
                <span>所属会话</span>
                <strong>{{ row.snapshot.conversationTitle || '未命名会话' }}</strong>
              </div>

              <p class="snapshot-list-card__preview">{{ formatMessagePreview(row.snapshot) }}</p>

              <dl class="snapshot-list-card__meta">
                <div>
                  <dt><UserRound :size="13" /> 人格与称呼</dt>
                  <dd>{{ formatPersona(row.snapshot) }}</dd>
                </div>
                <div>
                  <dt><Clock3 :size="13" /> 快照时间</dt>
                  <dd>{{ formatDateTime(row.snapshot.createdAt) || '未知' }}</dd>
                </div>
                <div>
                  <dt><Gauge :size="13" /> Token 总量</dt>
                  <dd>{{ formatTokenCount(row.snapshot.totalTokens) }}</dd>
                </div>
              </dl>
            </div>

            <div class="snapshot-list-card__action">
              <NButton
                type="primary"
                secondary
                size="small"
                @click="viewSnapshotDetail(row.snapshot)"
              >
                <template #icon>
                  <Eye :size="15" />
                </template>
                查看详情
              </NButton>
            </div>
          </article>
        </div>

        <div v-if="nextCursor" class="snapshot-list-more">
          <NButton :loading="isLoadingMore" secondary @click="loadMoreSnapshots">
            加载更多
          </NButton>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped lang="scss">
/* 页面骨架：与模型配置页保持相同的留白、背景和品牌视觉。 */
.snapshot-list-page {
  min-height: 100%;
  background:
    radial-gradient(circle at 88% 0%, rgb(47 125 91 / 8%), transparent 30%),
    var(--color-surface-page, #f4f7f4);
}

.snapshot-list-page__inner {
  display: flex;
  width: min(1080px, 100%);
  flex-direction: column;
  gap: 22px;
  margin: 0 auto;
  padding: 38px 24px 64px;
}

.snapshot-list-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

.snapshot-list-header__eyebrow {
  margin: 0 0 8px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.16em;
}

.snapshot-list-header__title {
  margin: 0;
  font-size: clamp(28px, 4vw, 38px);
  letter-spacing: -0.035em;
}

.snapshot-list-header__description {
  max-width: 680px;
  margin: 12px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 14px;
  line-height: 1.7;
}

/* 加载、异常和空列表共用同一块居中状态区，减少页面布局跳动。 */
.snapshot-list-state {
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

.snapshot-list-state h2 {
  margin: 4px 0 0;
  color: var(--color-text-primary, #18231d);
}

.snapshot-list-state p {
  max-width: 460px;
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
}

.snapshot-list-state__icon {
  display: grid;
  width: 56px;
  height: 56px;
  place-items: center;
  border-radius: 17px;
  background: rgb(196 75 75 / 9%);
  color: var(--color-error, #c44b4b);
}

.snapshot-list-state__icon--empty {
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

/* 列表项采用单列卡片：优先保证长会话标题和消息摘要可读。 */
.snapshot-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.snapshot-list-card {
  display: flex;
  align-items: stretch;
  gap: 18px;
  padding: 20px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background: var(--color-surface-card, #fff);
  box-shadow: 0 8px 28px rgb(24 35 29 / 4%);
  transition:
    border-color 160ms ease,
    box-shadow 160ms ease,
    transform 160ms ease;
}

.snapshot-list-card:hover {
  border-color: var(--color-border-strong, #c9d5cd);
  box-shadow: var(--shadow-card, 0 14px 40px rgb(24 35 29 / 8%));
  transform: translateY(-1px);
}

.snapshot-list-card__main {
  min-width: 0;
  flex: 1;
}

.snapshot-list-card__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.snapshot-list-card__identity {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
}

.snapshot-list-card__icon {
  display: grid;
  width: 42px;
  height: 42px;
  flex: none;
  place-items: center;
  border-radius: 13px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.snapshot-list-card__title-wrap {
  min-width: 0;
}

.snapshot-list-card__title-wrap h2 {
  margin: 0;
  overflow: hidden;
  font-size: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snapshot-list-card__title-wrap p {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 4px 0 0;
  overflow: hidden;
  color: var(--color-text-secondary, #64736b);
  font-family: var(--font-mono, monospace);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snapshot-list-card__conversation {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  color: var(--color-text-secondary, #64736b);
  font-size: 12px;
}

.snapshot-list-card__conversation span {
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--color-surface-subtle, #eef4ef);
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.snapshot-list-card__conversation strong {
  color: var(--color-text-primary, #18231d);
  font-weight: 650;
}

.snapshot-list-card__preview {
  display: -webkit-box;
  margin: 11px 0 0;
  overflow: hidden;
  color: var(--color-text-secondary, #64736b);
  font-size: 13px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.snapshot-list-card__meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px 18px;
  margin: 18px 0 0;
  padding-top: 15px;
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

.snapshot-list-card__meta div {
  min-width: 0;
}

.snapshot-list-card__meta dt {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.snapshot-list-card__meta dd {
  margin: 5px 0 0;
  overflow: hidden;
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snapshot-list-card__action {
  display: flex;
  flex: none;
  align-items: center;
}

.snapshot-list-more {
  display: flex;
  justify-content: center;
  padding-top: 6px;
}

@media (max-width: 800px) {
  .snapshot-list-page__inner {
    padding: 26px 14px 44px;
  }

  .snapshot-list-header {
    align-items: flex-start;
    flex-direction: column;
  }

  .snapshot-list-card {
    flex-direction: column;
  }

  .snapshot-list-card__action {
    justify-content: flex-end;
  }
}

@media (max-width: 620px) {
  .snapshot-list-card__meta {
    grid-template-columns: 1fr;
  }

  .snapshot-list-card__title-wrap h2 {
    white-space: normal;
  }

  .snapshot-list-card__title-wrap p {
    align-items: flex-start;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .snapshot-list-card__action .n-button {
    width: 100%;
  }
}
</style>
