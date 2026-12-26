<script setup lang="ts">
import { Info, Save } from '@lucide/vue'
import {
  NAlert,
  NButton,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NSelect,
  NSwitch,
  NTooltip,
  type FormInst,
  type FormRules,
  type SelectOption,
} from 'naive-ui'
import { computed, reactive, ref, watch } from 'vue'

import { LLM_PROTOCOL_OPTIONS, getProtocolMeta } from '@/features/llm-config/constants'
import type { LLMConfig, LLMConfigInput, LLMProtocol } from '@/types/models'

const props = defineProps<{
  show: boolean
  config: LLMConfig | null
  saving: boolean
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
  submit: [payload: LLMConfigInput, configId: string | null]
}>()

const formRef = ref<FormInst | null>(null)
const validationError = ref('')

const form = reactive({
  name: '',
  protocol: 'chat_completions' as LLMProtocol,
  baseUrl: '',
  model: '',
  apiKey: '',
  clearApiKey: false,
  temperature: 0.7 as number | null,
  maxTokens: 8192 as number | null,
  timeoutSeconds: 60 as number | null,
  maxContextTokens: 64_000 as number | null,
  isDefault: false,
  enabled: true,
})

const visible = computed({
  get: () => props.show,
  set: (value: boolean) => emit('update:show', value),
})

const isEditing = computed(() => props.config !== null)
const protocolMeta = computed(() => getProtocolMeta(form.protocol))
const hasStoredKey = computed(() => Boolean(props.config?.hasApiKey))

const protocolOptions: SelectOption[] = LLM_PROTOCOL_OPTIONS.map((option) => ({
  label: option.label,
  value: option.value,
}))

const rules: FormRules = {
  name: [
    { required: true, message: '请输入配置名称', trigger: ['input', 'blur'] },
    { max: 100, message: '最多 100 个字符', trigger: ['input', 'blur'] },
  ],
  protocol: {
    required: true,
    message: '请选择响应协议',
    trigger: ['change', 'blur'],
  },
  baseUrl: [
    { required: true, message: '请输入 Base URL', trigger: ['input', 'blur'] },
    {
      validator: (_rule, value: string) => {
        if (!value?.trim()) {
          return true
        }
        return /^https?:\/\//i.test(value.trim())
          ? true
          : new Error('Base URL 必须以 http:// 或 https:// 开头')
      },
      trigger: ['input', 'blur'],
    },
  ],
  model: {
    required: true,
    message: '请输入模型名称',
    trigger: ['input', 'blur'],
  },
}

const apiKeyPlaceholder = computed(() => {
  if (!isEditing.value) {
    return '输入 API Key；本地模型可留空'
  }
  if (props.config?.hasApiKey) {
    return `已保存（•••• ${props.config.apiKeyLast4}），留空保持不变`
  }
  return '当前未保存 API Key，留空保持不变'
})

function syncForm(): void {
  const config = props.config
  form.name = config?.name ?? ''
  form.protocol = config?.protocol ?? 'chat_completions'
  form.baseUrl = config?.baseUrl ?? ''
  form.model = config?.model ?? ''
  form.apiKey = ''
  form.clearApiKey = false
  form.temperature = config?.defaultParams.temperature ?? 0.7
  form.maxTokens = config?.defaultParams.maxTokens ?? 8192
  form.timeoutSeconds = config?.defaultParams.timeoutSeconds ?? 60
  form.maxContextTokens = config?.maxContextTokens ?? 64_000
  form.isDefault = config?.isDefault ?? false
  form.enabled = config?.enabled ?? true
  validationError.value = ''
  void formRef.value?.restoreValidation()
}

watch(
  () => [props.show, props.config] as const,
  ([isVisible]) => {
    if (isVisible) {
      syncForm()
    }
  },
)

function handleEnabledChange(value: boolean): void {
  form.enabled = value
  if (!value) {
    form.isDefault = false
  }
}

function handleProtocolChange(value: LLMProtocol): void {
  form.protocol = value
  if (!form.baseUrl.trim()) {
    form.baseUrl = getProtocolMeta(value).baseUrlPlaceholder
  }
}

function clearStoredApiKey(): void {
  form.apiKey = ''
  form.clearApiKey = true
}

function undoClearApiKey(): void {
  form.clearApiKey = false
}

async function handleSubmit(): Promise<void> {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }

  const maxTokens = Math.round(form.maxTokens ?? 8192)
  const temperature = Number((form.temperature ?? 0.7).toFixed(2))
  if (temperature < 0 || temperature > 2) {
    validationError.value = 'Temperature 必须在 0 到 2 之间'
    return
  }
  if (maxTokens < 1) {
    validationError.value = '最大生成 Token 必须大于 0'
    return
  }
  validationError.value = ''

  // 先构造公共字段；apiKey 仅在需要替换或清除时才显式传入，留空表示沿用原密钥。
  const payload: LLMConfigInput = {
    name: form.name.trim(),
    protocol: form.protocol,
    baseUrl: form.baseUrl.trim().replace(/\/+$/, ''),
    model: form.model.trim(),
    defaultParams: {
      temperature,
      maxTokens: maxTokens,
      timeoutSeconds: form.timeoutSeconds === null ? undefined : Math.round(form.timeoutSeconds),
    },
    maxContextTokens: form.maxContextTokens === null ? null : Math.round(form.maxContextTokens),
    isDefault: form.isDefault && form.enabled,
    enabled: form.enabled,
  }

  if (form.clearApiKey) {
    payload.apiKey = null
  } else if (form.apiKey.trim()) {
    payload.apiKey = form.apiKey.trim()
  }

  emit('submit', payload, props.config?.id ?? null)
}
</script>

<template>
  <NDrawer v-model:show="visible" placement="right" width="min(520px, 100vw)">
    <NDrawerContent
      :title="isEditing ? '编辑模型配置' : '新增模型配置'"
      closable
      :native-scrollbar="false"
    >
      <div class="config-form">
        <NAlert type="info" :show-icon="false">
          API Key 只保存在服务端并按密钥管理，保存后不会再次以明文返回。
        </NAlert>

        <NForm
          ref="formRef"
          :model="form"
          :rules="rules"
          label-placement="top"
          :show-require-mark="false"
          @submit.prevent="handleSubmit"
        >
          <NFormItem label="配置名称" path="name">
            <NInput v-model:value="form.name" maxlength="100" placeholder="例如：DeepSeek 主力" />
          </NFormItem>

          <div class="config-form__grid">
            <NFormItem label="响应协议" path="protocol">
              <NSelect
                :value="form.protocol"
                :options="protocolOptions"
                @update:value="handleProtocolChange"
              />
            </NFormItem>

            <NFormItem label="模型名称" path="model">
              <NInput v-model:value="form.model" placeholder="例如：deepseek-chat" />
            </NFormItem>
          </div>
          <p class="config-form__hint">{{ protocolMeta.description }}</p>

          <NFormItem label="Base URL" path="baseUrl">
            <NInput v-model:value="form.baseUrl" :placeholder="protocolMeta.baseUrlPlaceholder" />
          </NFormItem>

          <NFormItem label="API Key">
            <NInput
              v-model:value="form.apiKey"
              type="password"
              show-password-on="click"
              :disabled="form.clearApiKey"
              :placeholder="apiKeyPlaceholder"
            />
          </NFormItem>

          <div v-if="isEditing && hasStoredKey" class="config-form__key-actions">
            <NButton v-if="!form.clearApiKey" text size="small" @click="clearStoredApiKey">
              清除已保存的密钥
            </NButton>
            <template v-else>
              <span class="config-form__clear-tip">保存后将清除当前 API Key</span>
              <NButton text size="small" type="primary" @click="undoClearApiKey"> 撤销 </NButton>
            </template>
          </div>

          <div class="config-form__grid config-form__grid--three">
            <NFormItem label="Temperature">
              <NInputNumber
                v-model:value="form.temperature"
                :min="0"
                :max="2"
                :step="0.1"
                :precision="2"
                class="w-full"
              />
            </NFormItem>

            <NFormItem>
              <template #label>
                <span class="config-form__label-with-tip">
                  最大生成 Token
                  <NTooltip trigger="hover" placement="top">
                    <template #trigger>
                      <button
                        type="button"
                        class="config-form__tip-button"
                        aria-label="查看最大生成 Token 说明"
                        @click.stop
                      >
                        <Info :size="13" />
                      </button>
                    </template>
                    仅作为单次生成上限，不会预扣额度；该值包含模型的推理 token，推理模型建议不低于
                    8192。
                  </NTooltip>
                </span>
              </template>
              <NInputNumber
                v-model:value="form.maxTokens"
                :min="1"
                :max="131072"
                :step="256"
                class="w-full"
              />
            </NFormItem>

            <NFormItem label="超时时间（秒）">
              <NInputNumber
                v-model:value="form.timeoutSeconds"
                :min="5"
                :max="600"
                :step="5"
                class="w-full"
              />
            </NFormItem>
          </div>

          <NFormItem label="最大上下文 Token（可选）">
            <NInputNumber
              v-model:value="form.maxContextTokens"
              :min="1024"
              :max="2000000"
              :step="1024"
              clearable
              placeholder="例如：64000"
              class="w-full"
            />
          </NFormItem>

          <div class="config-form__switches">
            <div class="config-switch-row">
              <div>
                <p class="config-switch-row__title">启用此配置</p>
                <p class="config-switch-row__description">停用后不能在新会话中被选择</p>
              </div>
              <NSwitch :value="form.enabled" @update:value="handleEnabledChange" />
            </div>

            <div class="config-switch-row">
              <div>
                <p class="config-switch-row__title">设为默认配置</p>
                <p class="config-switch-row__description">创建新会话时优先使用此模型</p>
              </div>
              <NSwitch v-model:value="form.isDefault" :disabled="!form.enabled" />
            </div>
          </div>
        </NForm>

        <NAlert v-if="validationError" type="error" :show-icon="false">
          {{ validationError }}
        </NAlert>
      </div>

      <template #footer>
        <div class="config-form__footer">
          <NButton @click="visible = false">取消</NButton>
          <NButton type="primary" :loading="saving" @click="handleSubmit">
            <template #icon>
              <Save :size="15" />
            </template>
            保存配置
          </NButton>
        </div>
      </template>
    </NDrawerContent>
  </NDrawer>
</template>

<style scoped lang="scss">
.config-form {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.config-form__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.config-form__grid--three {
  grid-template-columns: repeat(3, 1fr);
}

/* 提示图标紧跟字段标题，完整说明放进 Tooltip，避免常驻文案把三列表单撑高。 */
.config-form__label-with-tip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  /* 三列表单宽度有限，标题必须保持单行；含推理的说明放到 Tooltip 中展示。 */
  white-space: nowrap;
}

.config-form__tip-button {
  display: inline-flex;
  width: 16px;
  height: 16px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--color-text-muted, #8a978f);
  cursor: help;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.config-form__tip-button:hover,
.config-form__tip-button:focus-visible {
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
  outline: none;
}

.config-form__hint {
  margin: -10px 0 14px;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
  line-height: 1.5;
}

.config-form__key-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: -12px 0 14px;
}

.config-form__clear-tip {
  color: var(--color-warning, #b87721);
  font-size: 11px;
}

.config-form__switches {
  overflow: hidden;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: 13px;
  background: var(--color-surface-card, #fff);
}

.config-switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 13px 14px;
}

.config-switch-row + .config-switch-row {
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

.config-switch-row__title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.config-switch-row__description {
  margin: 3px 0 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
}

.config-form__footer {
  display: flex;
  width: 100%;
  justify-content: flex-end;
  gap: 9px;
}

@media (max-width: 560px) {
  .config-form__grid,
  .config-form__grid--three {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
