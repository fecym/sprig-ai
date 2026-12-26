<script setup lang="ts">
import { RotateCcw, Save } from '@lucide/vue'
import {
  NAlert,
  NButton,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NInput,
  NTag,
  useDialog,
  type FormInst,
  type FormRules,
} from 'naive-ui'
import { computed, reactive, ref, watch } from 'vue'

import type { AISettings, AISettingsInput, PersonaTemplate } from '@/types/models'

const props = defineProps<{
  show: boolean
  settings: AISettings | null
  templates: PersonaTemplate[]
  saving: boolean
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
  save: [payload: AISettingsInput]
  reset: []
}>()

const dialog = useDialog()
const formRef = ref<FormInst | null>(null)
const validationError = ref('')
const savedPersonaPrompt = ref('')

const draft = reactive<Required<AISettingsInput>>({
  aiName: '小语',
  userAlias: '你',
  personaKey: 'gentle_sister',
  personaPrompt: '',
})

const rules: FormRules = {
  aiName: [
    { required: true, message: '请输入 AI 的自称', trigger: ['input', 'blur'] },
    { max: 30, message: '最多 30 个字符', trigger: ['input', 'blur'] },
  ],
  userAlias: [
    { required: true, message: '请输入 AI 对用户的称呼', trigger: ['input', 'blur'] },
    { max: 30, message: '最多 30 个字符', trigger: ['input', 'blur'] },
  ],
  personaPrompt: [{ max: 4000, message: '最多 4000 个字符', trigger: ['input', 'blur'] }],
}

const visible = computed({
  get: () => props.show,
  set: (value: boolean) => emit('update:show', value),
})

const selectedTemplate = computed(
  () =>
    props.templates.find((template) => template.key === draft.personaKey) ??
    props.templates.find((template) => template.isDefault) ??
    props.templates[0] ??
    null,
)

function syncDraft(): void {
  const settings = props.settings
  const defaultTemplate =
    props.templates.find((template) => template.isDefault) ?? props.templates[0]

  draft.aiName = settings?.aiName ?? '小语'
  draft.userAlias = settings?.userAlias ?? '你'
  draft.personaKey = settings?.personaKey ?? defaultTemplate?.key ?? 'gentle_sister'
  const currentTemplate =
    props.templates.find((template) => template.key === draft.personaKey) ?? defaultTemplate
  draft.personaPrompt =
    settings?.personaPrompt ?? currentTemplate?.personaPrompt ?? currentTemplate?.description ?? ''
  // 保存时用它比较用户是否真的修改了人格提示词，未修改就不把该字段发给后端。
  savedPersonaPrompt.value = draft.personaPrompt
  validationError.value = ''
}

watch(
  () => props.show,
  (isVisible) => {
    if (isVisible) {
      syncDraft()
    }
  },
)

watch(
  () => props.settings,
  () => {
    if (props.show) {
      syncDraft()
    }
  },
)

function selectTemplate(template: PersonaTemplate): void {
  draft.personaKey = template.key
  draft.personaPrompt = template.personaPrompt ?? template.description
  validationError.value = ''
  void formRef.value?.restoreValidation()
}

async function handleSave(): Promise<void> {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  if (!draft.personaKey) {
    validationError.value = '请选择一个性格模板'
    return
  }
  validationError.value = ''
  const payload: AISettingsInput = {
    aiName: draft.aiName.trim(),
    userAlias: draft.userAlias.trim(),
    personaKey: draft.personaKey,
  }
  const personaPrompt = draft.personaPrompt.trim()
  // 只有用户调整过人格提示词才提交，未调整时由后端保留当前会话副本或使用模板内容。
  if (personaPrompt !== savedPersonaPrompt.value.trim()) {
    payload.personaPrompt = personaPrompt
  }
  emit('save', payload)
}

function confirmReset(): void {
  dialog.warning({
    title: '恢复默认 AI 设置',
    content: '当前会话的自称、称呼、性格模板和人格提示词都会被恢复为默认值，历史消息不会受影响。',
    positiveText: '恢复默认',
    negativeText: '取消',
    onPositiveClick: () => {
      emit('reset')
    },
  })
}
</script>

<template>
  <NDrawer v-model:show="visible" placement="right" width="min(500px, 100vw)">
    <NDrawerContent title="AI 人格设置" closable :native-scrollbar="false">
      <div class="ai-settings">
        <NAlert type="info" :show-icon="false">
          修改只影响当前会话的下一次 AI 回复，不会改写已经产生的历史消息。
        </NAlert>

        <NForm
          ref="formRef"
          class="ai-settings__form"
          :model="draft"
          :rules="rules"
          label-placement="top"
          :show-require-mark="false"
          @submit.prevent="handleSave"
        >
          <section class="ai-settings__section">
            <div class="ai-settings__section-heading">
              <h3>称呼设置</h3>
              <p>决定 AI 如何称呼自己，以及如何称呼你。</p>
            </div>

            <div class="ai-settings__row">
              <NFormItem label="AI 自称" path="aiName">
                <NInput
                  v-model:value="draft.aiName"
                  maxlength="30"
                  show-count
                  placeholder="例如：小语"
                />
              </NFormItem>

              <NFormItem label="如何称呼你" path="userAlias">
                <NInput
                  v-model:value="draft.userAlias"
                  maxlength="30"
                  show-count
                  placeholder="例如：林晓、你、朋友"
                />
              </NFormItem>
            </div>
          </section>

          <section class="ai-settings__section">
            <div class="ai-settings__section-heading">
              <h3>性格模板</h3>
              <p>选择一个基础性格，选中后可查看它的性格特点。</p>
            </div>

            <div class="persona-picker">
              <div class="persona-picker__grid" role="radiogroup" aria-label="性格模板">
                <button
                  v-for="template in templates"
                  :key="template.key"
                  type="button"
                  role="radio"
                  class="persona-option"
                  :class="{ 'persona-option--active': draft.personaKey === template.key }"
                  :aria-checked="draft.personaKey === template.key"
                  @click="selectTemplate(template)"
                >
                  <span class="persona-option__copy">
                    <strong>{{ template.name }}</strong>
                    <small>{{ template.description }}</small>
                  </span>
                  <span
                    v-if="draft.personaKey === template.key"
                    class="persona-option__check"
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                </button>
              </div>

              <div
                v-if="selectedTemplate && selectedTemplate.highlights.length > 0"
                class="persona-traits"
              >
                <span class="persona-traits__label">性格特点</span>
                <div class="persona-traits__tags">
                  <NTag
                    v-for="highlight in selectedTemplate.highlights"
                    :key="highlight"
                    size="small"
                    :bordered="false"
                  >
                    {{ highlight }}
                  </NTag>
                </div>
              </div>
            </div>
          </section>

          <section class="ai-settings__section ai-settings__section--prompt">
            <div class="ai-settings__section-heading">
              <h3>人格提示词</h3>
              <p>默认跟随所选模板；只有你调整后，才会保存为当前会话自己的副本。</p>
            </div>

            <NFormItem path="personaPrompt">
              <NInput
                v-model:value="draft.personaPrompt"
                type="textarea"
                :autosize="{ minRows: 5, maxRows: 10 }"
                maxlength="4000"
                show-count
                placeholder="默认使用所选模板的人格提示词；只有你调整后才会保存到当前会话。"
              />
            </NFormItem>
          </section>
        </NForm>

        <NAlert v-if="validationError" type="error" :show-icon="false">
          {{ validationError }}
        </NAlert>
      </div>

      <template #footer>
        <div class="ai-settings__footer">
          <NButton secondary :loading="saving" @click="confirmReset">
            <template #icon>
              <RotateCcw :size="15" />
            </template>
            恢复默认
          </NButton>

          <div class="flex items-center gap-2">
            <NButton @click="visible = false">取消</NButton>
            <NButton type="primary" :loading="saving" @click="handleSave">
              <template #icon>
                <Save :size="15" />
              </template>
              保存设置
            </NButton>
          </div>
        </div>
      </template>
    </NDrawerContent>
  </NDrawer>
</template>

<style scoped lang="scss">
.ai-settings {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ai-settings__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ai-settings__section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border: 1px solid #e4ebe7;
  border-radius: 15px;
  background: #fbfcfb;
}

.ai-settings__section :deep(.n-form-item) {
  margin-bottom: 0;
}

.ai-settings__section-heading h3 {
  margin: 0;
  color: var(--color-text-primary, #18231d);
  font-size: 13px;
  font-weight: 700;
}

.ai-settings__section-heading p {
  margin: 4px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 11px;
  line-height: 1.55;
}

.ai-settings__row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.persona-picker {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 10px;
}

.persona-picker__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.persona-option {
  display: flex;
  min-width: 0;
  min-height: 58px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: 12px;
  background: var(--color-surface-card, #fff);
  color: var(--color-text-primary, #18231d);
  cursor: pointer;
  text-align: left;
  transition:
    border-color 150ms ease,
    background-color 150ms ease,
    box-shadow 150ms ease;
}

.persona-option:hover {
  border-color: var(--color-border-strong, #c9d5cd);
  background: var(--color-surface-subtle, #eef4ef);
}

.persona-option--active {
  border-color: var(--color-brand-primary, #2f7d5b);
  background: rgb(47 125 91 / 5%);
  box-shadow: 0 0 0 2px rgb(47 125 91 / 8%);
}

.persona-option__copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.persona-option__copy strong {
  overflow: hidden;
  color: currentColor;
  font-size: 12px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.persona-option__copy small {
  overflow: hidden;
  color: var(--color-text-secondary, #64736b);
  font-size: 10px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.persona-option--active .persona-option__copy strong {
  color: var(--color-brand-primary, #2f7d5b);
}

.persona-option__check {
  display: grid;
  width: 20px;
  height: 20px;
  flex: none;
  place-items: center;
  border-radius: 50%;
  background: var(--color-brand-primary, #2f7d5b);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.persona-traits {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 10px;
  background: var(--color-surface-subtle, #eef4ef);
}

.persona-traits__label {
  flex: none;
  padding-top: 2px;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.persona-traits__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.ai-settings__section--prompt :deep(.n-input__textarea-el) {
  line-height: 1.65;
}

.ai-settings__footer {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

@media (max-width: 520px) {
  .ai-settings__section {
    padding: 12px;
  }

  .ai-settings__row {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .persona-picker__grid {
    grid-template-columns: 1fr;
  }

  .ai-settings__footer {
    align-items: stretch;
    flex-direction: column-reverse;
  }

  .ai-settings__footer > :last-child {
    justify-content: flex-end;
  }
}
</style>
