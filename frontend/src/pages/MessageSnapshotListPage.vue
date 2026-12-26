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
import { NButton, NPagination, NSpin, NTag, useMessage } from 'naive-ui'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { snapshotsApi } from '@/api/snapshots'
import { getProtocolLabel } from '@/features/llm-config/constants'
import MessageSnapshotModal from '@/features/snapshots/components/MessageSnapshotModal.vue'
import type { MessageSnapshotListItem } from '@/types/models'
import { getErrorMessage } from '@/utils/error'
import { getFinishReasonMeta } from '@/utils/finish-reason'
import { formatDateTime } from '@/utils/format'

type SnapshotTagType = 'success' | 'warning' | 'error' | 'info'

interface SnapshotStatusMeta {
  type: SnapshotTagType
  label: string
}

/** 快照列表采用传统页码分页，每页固定 20 条。 */
const PAGE_SIZE = 20

const router = useRouter()
const toast = useMessage()

/**
 * 快照列表属于页面级数据，只保存在当前页面，不进入 Pinia。
 *
 * total 用于分页组件计算总页数，currentPage 表示当前请求的页码；
 * isLoading/loadError 控制加载与异常状态，不再使用游标分页。
 */
const snapshots = ref<MessageSnapshotListItem[]>([])
const total = ref(0)
const currentPage = ref(1)
const isLoading = ref(true)
const loadError = ref('')

// 快照详情不再跳转新页面，而是把 messageId 交给弹窗组件自行请求和展示。
const snapshotModalVisible = ref(false)
const snapshotMessageId = ref<string | null>(null)

// 防止快速切换页码或刷新时，较慢的旧请求覆盖新页的数据。
let requestToken = 0

/**
 * 把快照结果换算为列表标签。
 *
 * 列表项同时包含快照结果字段和消息当前状态，优先使用更明确的错误码/消息状态：
 * - 有错误码或消息失败：生成异常；
 * - 消息被取消或 finishReason=canceled：已停止；
 * - 消息中断：已中断；
 * - 消息仍在 pending/streaming：生成中；
 * - length、content_filter 等非正常结束：按具体原因显示警告；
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
    return { type: 'warning', label: '生成已中断' }
  }
  if (item.messageStatus === 'pending' || item.messageStatus === 'streaming') {
    return { type: 'info', label: '生成中' }
  }

  const finishMeta = getFinishReasonMeta(item.finishReason)
  if (finishMeta.isAbnormal) {
    return { type: finishMeta.tone, label: finishMeta.label }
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

/** 列表只展示正文摘要；空正文时优先展示异常结束原因，避免列表只写“暂无正文”。 */
function formatMessagePreview(item: MessageSnapshotListItem): string {
  const preview = item.messagePreview.trim()
  if (preview && preview !== '暂无正文内容') {
    return preview
  }
  const finishMeta = getFinishReasonMeta(item.finishReason)
  if (finishMeta.isAbnormal) {
    return finishMeta.description
  }
  return '这条消息暂时没有可展示的正文内容'
}

/** Token 用量使用本地化数字，便于快速区分短回复和长上下文生成。 */
function formatTokenCount(value: number): string {
  return value.toLocaleString('zh-CN')
}

/**
 * 按页码加载快照列表。
 *
 * @param page 要请求的页码；页码从 1 开始，默认加载当前页。
 */
async function loadSnapshots(page = currentPage.value): Promise<void> {
  const currentToken = ++requestToken
  isLoading.value = true
  loadError.value = ''

  try {
    const response = await snapshotsApi.list({ page: page, size: PAGE_SIZE })
    // 只有最后一次请求可以写入页面，避免旧页码响应覆盖新页码。
    if (currentToken !== requestToken) {
      return
    }
    snapshots.value = response.list
    total.value = response.total
    currentPage.value = page
  } catch (error) {
    if (currentToken !== requestToken) {
      return
    }
    const message = getErrorMessage(error, '加载快照列表失败')
    if (snapshots.value.length > 0) {
      // 翻页失败时保留当前页列表，仅提示错误，避免页面突然清空。
      toast.error(message)
    } else {
      snapshots.value = []
      total.value = 0
      loadError.value = message
    }
  } finally {
    if (currentToken === requestToken) {
      isLoading.value = false
    }
  }
}

/** 刷新按钮重新请求当前页，保留用户所在页码。 */
function refreshSnapshots(): void {
  void loadSnapshots(currentPage.value)
}

/** 页码变化时请求对应页；total 清零后分页组件会自动回到第一页。 */
function handlePageChange(page: number): void {
  void loadSnapshots(page)
}

/** 在当前列表页打开快照详情弹窗，详情接口只需要全局唯一的 messageId。 */
function viewSnapshotDetail(item: MessageSnapshotListItem): void {
  snapshotMessageId.value = item.messageId
  snapshotModalVisible.value = true
}

/** 空列表时提供去聊天页的入口，用户产生新回复后即可回来查看快照。 */
async function goToChat(): Promise<void> {
  await router.push({ name: 'chat' })
}

onMounted(() => {
  void loadSnapshots(1)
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

        <div class="snapshot-list-header__actions">
          <span v-if="!isLoading" class="snapshot-list-header__total">共 {{ total }} 条</span>
          <NButton secondary size="large" :loading="isLoading" @click="refreshSnapshots">
            <template #icon>
              <RefreshCw :size="16" />
            </template>
            刷新列表
          </NButton>
        </div>
      </header>

      <!-- 头部和分页保持固定，只有列表内容区滚动，翻页时不会回到页面顶部。 -->
      <div class="snapshot-list-scroll">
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

        <div v-else class="snapshot-list">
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
      </div>

      <div v-if="snapshotRows.length > 0 && total > PAGE_SIZE" class="snapshot-list-pagination">
        <NPagination
          :page="currentPage"
          :page-size="PAGE_SIZE"
          :item-count="total"
          :page-slot="7"
          @update:page="handlePageChange"
        />
      </div>
    </div>

    <!-- 详情使用弹窗展示，关闭后仍停留在当前页码的列表，不丢失滚动和分页上下文。 -->
    <MessageSnapshotModal v-model:show="snapshotModalVisible" :message-id="snapshotMessageId" />
  </div>
</template>

<style scoped lang="scss">
/* 页面骨架：与模型配置页保持相同的留白、背景和品牌视觉。 */
.snapshot-list-page {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  /* 页面填满主内容区并自行管理滚动，避免整个文档跟随列表一起滚动。 */
  overflow: hidden;
  background:
    radial-gradient(circle at 88% 0%, rgb(47 125 91 / 8%), transparent 30%),
    var(--color-surface-page, #f4f7f4);
}

.snapshot-list-page__inner {
  display: flex;
  width: min(1080px, 100%);
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 20px;
  margin: 0 auto;
  padding: 38px 24px 0;
}

.snapshot-list-header {
  display: flex;
  flex: none;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

/* 数据区独占剩余高度并独立滚动；滚动条不会带动标题、刷新按钮和分页。 */
.snapshot-list-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  /* 横向不额外加内边距，保证快照卡片与页面头部左右对齐。 */
  padding: 2px 0 28px;
  overscroll-behavior: contain;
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

.snapshot-list-header__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
}

.snapshot-list-header__total {
  color: var(--color-text-muted, #8a978f);
  font-size: 12px;
}

.snapshot-list-pagination {
  display: flex;
  flex: none;
  justify-content: center;
  padding: 14px 0 24px;
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

@media (max-width: 800px) {
  .snapshot-list-page__inner {
    gap: 16px;
    padding: 26px 14px 0;
  }

  .snapshot-list-header {
    align-items: flex-start;
    flex-direction: column;
  }

  .snapshot-list-scroll {
    padding: 2px 0 20px;
  }

  .snapshot-list-pagination {
    padding: 12px 0 18px;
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
