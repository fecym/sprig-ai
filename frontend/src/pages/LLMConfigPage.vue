<script setup lang="ts">
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock3,
  KeyRound,
  MoreHorizontal,
  Pencil,
  PlugZap,
  Plus,
  Server,
  SlidersHorizontal,
} from '@lucide/vue'
import { NAlert, NButton, NDropdown, NSpin, NTag, useDialog, type DropdownOption } from 'naive-ui'
import { ref } from 'vue'

import LLMConfigFormDrawer from '@/features/llm-config/components/LLMConfigFormDrawer.vue'
import { useLLMConfigs } from '@/features/llm-config/composables/useLLMConfigs'
import { getProtocolLabel } from '@/features/llm-config/constants'
import type { LLMConfig, LLMConfigInput } from '@/types/models'
import { formatCompactNumber, formatDateTime } from '@/utils/format'

const dialog = useDialog()
const {
  configs,
  isLoading,
  loadError,
  testingId,
  loadConfigs,
  saveConfig,
  testConfig,
  setDefaultConfig,
  toggleConfig,
  deleteConfig,
} = useLLMConfigs()

const drawerVisible = ref(false)
const editingConfig = ref<LLMConfig | null>(null)
const isSaving = ref(false)

function openCreateDrawer(): void {
  editingConfig.value = null
  drawerVisible.value = true
}

function openEditDrawer(config: LLMConfig): void {
  editingConfig.value = config
  drawerVisible.value = true
}

async function handleSubmit(payload: LLMConfigInput, configId: string | null): Promise<void> {
  isSaving.value = true
  try {
    const saved = await saveConfig(payload, configId)
    if (saved) {
      drawerVisible.value = false
      editingConfig.value = null
    }
  } finally {
    isSaving.value = false
  }
}

function getMenuOptions(config: LLMConfig): DropdownOption[] {
  return [
    {
      label: '设为默认配置',
      key: 'default',
      disabled: !config.enabled || config.isDefault,
    },
    {
      label: config.enabled ? '停用配置' : '启用配置',
      key: 'toggle',
    },
    {
      type: 'divider',
      key: 'divider',
    },
    {
      label: '删除配置',
      key: 'delete',
    },
  ]
}

function handleMenuSelect(key: string, config: LLMConfig): void {
  if (key === 'default') {
    void setDefaultConfig(config.id)
  } else if (key === 'toggle') {
    void toggleConfig(config.id)
  } else if (key === 'delete') {
    confirmDelete(config)
  }
}

function confirmDelete(config: LLMConfig): void {
  dialog.warning({
    title: '删除模型配置',
    content: `确定删除「${config.name}」吗？正在被会话引用的配置无法直接删除，需要先停用或切换会话模型。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await deleteConfig(config.id)
    },
  })
}
</script>

<template>
  <div class="settings-page">
    <div class="settings-page__inner">
      <header class="settings-header">
        <div>
          <p class="settings-header__eyebrow">MODEL CONNECTIONS</p>
          <h1 class="settings-header__title">模型配置</h1>
          <p class="settings-header__description">
            管理可以用于聊天的 LLM 服务。每个配置包含响应协议、服务地址、模型和密钥信息。
          </p>
        </div>

        <NButton type="primary" size="large" @click="openCreateDrawer">
          <template #icon>
            <Plus :size="17" />
          </template>
          新增配置
        </NButton>
      </header>

      <NAlert
        v-if="
          !isLoading &&
          !loadError &&
          configs.length > 0 &&
          !configs.some((item) => item.isDefault && item.enabled)
        "
        class="settings-alert"
        type="warning"
        :show-icon="false"
      >
        当前没有启用的默认模型配置。新建会话时需要手动选择模型。
      </NAlert>

      <!-- 页面头部固定，只有数据区内部滚动，避免配置较多时整页一起卷走。 -->
      <div class="settings-scroll">
        <div v-if="isLoading && configs.length === 0" class="settings-state">
          <NSpin size="medium" />
          <p>正在加载模型配置…</p>
        </div>

        <div v-else-if="loadError" class="settings-state settings-state--error">
          <span class="settings-state__icon"><CircleAlert :size="24" /></span>
          <h2>模型配置加载失败</h2>
          <p>{{ loadError }}</p>
          <NButton type="primary" secondary @click="loadConfigs">重新加载</NButton>
        </div>

        <div v-else-if="configs.length === 0" class="settings-empty">
          <span class="settings-empty__icon"><Server :size="26" /></span>
          <h2>还没有模型配置</h2>
          <p>添加一个 LLM 服务后，就可以在会话中选择模型并开始聊天。</p>
          <NButton type="primary" @click="openCreateDrawer">
            <template #icon>
              <Plus :size="16" />
            </template>
            新增第一个配置
          </NButton>
        </div>

        <div v-else class="config-grid">
          <article
            v-for="config in configs"
            :key="config.id"
            class="config-card"
            :class="{ 'config-card--disabled': !config.enabled }"
          >
            <header class="config-card__header">
              <div class="config-card__identity">
                <span class="config-card__icon"><Server :size="19" /></span>
                <div class="config-card__title-wrap">
                  <h2 class="config-card__title">{{ config.name }}</h2>
                  <div class="config-card__tags">
                    <NTag v-if="config.isDefault" size="tiny" type="success" :bordered="false">
                      默认
                    </NTag>
                    <NTag size="tiny" :type="config.enabled ? 'info' : 'default'" :bordered="false">
                      {{ config.enabled ? '已启用' : '已停用' }}
                    </NTag>
                  </div>
                </div>
              </div>

              <NDropdown
                trigger="click"
                placement="bottom-end"
                :options="getMenuOptions(config)"
                @select="(key: string) => handleMenuSelect(key, config)"
              >
                <NButton quaternary circle size="small" aria-label="配置操作">
                  <template #icon>
                    <MoreHorizontal :size="18" />
                  </template>
                </NButton>
              </NDropdown>
            </header>

            <div class="config-card__model">
              <div>
                <p class="config-card__label">MODEL</p>
                <code class="config-card__model-name">{{ config.model }}</code>
              </div>
              <NTag size="small" :bordered="false">
                {{ getProtocolLabel(config.protocol) }}
              </NTag>
            </div>

            <div class="config-card__url">
              <Server :size="14" />
              <span :title="config.baseUrl">{{ config.baseUrl }}</span>
            </div>

            <dl class="config-card__meta">
              <div>
                <dt><KeyRound :size="13" /> API Key</dt>
                <dd>
                  {{ config.hasApiKey ? `•••• ${config.apiKeyLast4}` : '未设置' }}
                </dd>
              </div>
              <div>
                <dt><SlidersHorizontal :size="13" /> Temperature</dt>
                <dd>{{ config.defaultParams.temperature }}</dd>
              </div>
              <div>
                <dt>最大生成 Token</dt>
                <dd>{{ formatCompactNumber(config.defaultParams.maxTokens) }}</dd>
              </div>
              <div>
                <dt>上下文</dt>
                <dd>{{ formatCompactNumber(config.maxContextTokens) }}</dd>
              </div>
            </dl>

            <div class="config-card__test">
              <span
                class="config-card__test-result"
                :class="{
                  'config-card__test-result--success': config.lastTestStatus === 'success',
                  'config-card__test-result--failed': config.lastTestStatus === 'failed',
                }"
                :title="config.lastTestMessage ?? undefined"
              >
                <CircleCheck v-if="config.lastTestStatus === 'success'" :size="14" />
                <CircleX v-else-if="config.lastTestStatus === 'failed'" :size="14" />
                <Clock3 v-else :size="14" />
                {{
                  config.lastTestStatus === 'success'
                    ? '连接正常'
                    : config.lastTestStatus === 'failed'
                      ? '连接失败'
                      : '尚未测试'
                }}
                <template v-if="config.lastTestAt">
                  · {{ formatDateTime(config.lastTestAt) }}
                </template>
              </span>
            </div>

            <footer class="config-card__footer">
              <div class="flex items-center gap-2">
                <NButton
                  size="small"
                  secondary
                  :loading="testingId === config.id"
                  @click="testConfig(config.id)"
                >
                  <template #icon>
                    <PlugZap :size="15" />
                  </template>
                  测试连接
                </NButton>
                <NButton size="small" quaternary @click="openEditDrawer(config)">
                  <template #icon>
                    <Pencil :size="15" />
                  </template>
                  编辑
                </NButton>
              </div>

              <NButton
                v-if="config.enabled && !config.isDefault"
                text
                size="small"
                type="primary"
                @click="setDefaultConfig(config.id)"
              >
                设为默认
              </NButton>
            </footer>
          </article>
        </div>
      </div>
    </div>

    <LLMConfigFormDrawer
      v-model:show="drawerVisible"
      :config="editingConfig"
      :saving="isSaving"
      @submit="handleSubmit"
    />
  </div>
</template>

<style scoped lang="scss">
.settings-page {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  /* 页面占满主内容区并自己管理滚动，不再让标题随数据区一起滚动。 */
  overflow: hidden;
  background:
    radial-gradient(circle at 92% 0%, rgb(47 125 91 / 8%), transparent 28%),
    var(--color-surface-page, #f4f7f4);
}

.settings-page__inner {
  display: flex;
  width: min(1120px, 100%);
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 24px;
  margin: 0 auto;
  padding: 38px 24px 0;
}

.settings-header {
  display: flex;
  flex: none;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

.settings-alert {
  flex: none;
}

/* 数据区独占剩余高度并独立滚动，滚动条只出现在配置卡片区域内。 */
.settings-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  /* 横向不额外加内边距，保证卡片左右边缘与页面头部严格对齐。 */
  padding: 2px 0 48px;
  overscroll-behavior: contain;
}

.settings-header__eyebrow {
  margin: 0 0 8px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.16em;
}

.settings-header__title {
  margin: 0;
  font-size: clamp(28px, 4vw, 38px);
  letter-spacing: -0.035em;
}

.settings-header__description {
  max-width: 620px;
  margin: 12px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 14px;
  line-height: 1.7;
}

.settings-state,
.settings-empty {
  display: flex;
  min-height: 330px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 36px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background: var(--color-surface-card, #fff);
  color: var(--color-text-secondary, #64736b);
  text-align: center;
}

.settings-state h2,
.settings-empty h2 {
  margin: 4px 0 0;
  color: var(--color-text-primary, #18231d);
}

.settings-state p,
.settings-empty p {
  max-width: 420px;
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
}

.settings-state__icon,
.settings-empty__icon {
  display: grid;
  width: 56px;
  height: 56px;
  place-items: center;
  border-radius: 17px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.settings-state--error .settings-state__icon {
  background: rgb(196 75 75 / 9%);
  color: var(--color-error, #c44b4b);
}

.config-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.config-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  padding: 20px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background: var(--color-surface-card, #fff);
  box-shadow: 0 8px 28px rgb(24 35 29 / 4%);
  transition:
    box-shadow 160ms ease,
    transform 160ms ease;
}

.config-card:hover {
  box-shadow: var(--shadow-card, 0 14px 40px rgb(24 35 29 / 8%));
  transform: translateY(-1px);
}

.config-card--disabled {
  opacity: 0.72;
  box-shadow: none;
}

.config-card--disabled:hover {
  box-shadow: none;
  transform: none;
}

.config-card__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.config-card__identity {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 11px;
}

.config-card__icon {
  display: grid;
  width: 40px;
  height: 40px;
  flex: none;
  place-items: center;
  border-radius: 12px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.config-card__title-wrap {
  min-width: 0;
}

.config-card__title {
  margin: 0;
  overflow: hidden;
  font-size: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.config-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 6px;
}

.config-card__model {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-top: 20px;
}

.config-card__label {
  margin: 0 0 4px;
  color: var(--color-text-muted, #8a978f);
  font-size: 9px;
  font-weight: 750;
  letter-spacing: 0.12em;
}

.config-card__model-name {
  color: var(--color-text-primary, #18231d);
  font-family: var(--font-mono, monospace);
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.config-card__url {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 12px;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--color-surface-subtle, #eef4ef);
  color: var(--color-text-secondary, #64736b);
  font-size: 11px;
}

.config-card__url span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.config-card__meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 13px 18px;
  margin: 18px 0 0;
}

.config-card__meta div {
  min-width: 0;
}

.config-card__meta dt {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.config-card__meta dd {
  margin: 4px 0 0;
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  font-weight: 600;
}

.config-card__test {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

.config-card__test-result {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
}

.config-card__test-result--success {
  color: var(--color-success, #2f7d5b);
}

.config-card__test-result--failed {
  color: var(--color-error, #c44b4b);
}

.config-card__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
}

@media (max-width: 820px) {
  .settings-page__inner {
    gap: 18px;
    padding: 26px 14px 0;
  }

  .settings-header {
    align-items: flex-start;
    flex-direction: column;
  }

  .settings-scroll {
    padding: 2px 0 32px;
  }

  .config-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 520px) {
  .config-card__meta {
    grid-template-columns: 1fr 1fr;
  }

  .config-card__footer {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
