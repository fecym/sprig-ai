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

const draft = reactive<AISettingsInput>({
  ai_name: '小语',
  user_alias: '你',
  persona_key: 'warm_companion',
  extra_instructions: '',
})

const rules: FormRules = {
  ai_name: [
    { required: true, message: '请输入 AI 的自称', trigger: ['input', 'blur'] },
    { max: 30, message: '最多 30 个字符', trigger: ['input', 'blur'] },
  ],
  user_alias: [
    { required: true, message: '请输入 AI 对用户的称呼', trigger: ['input', 'blur'] },
    { max: 30, message: '最多 30 个字符', trigger: ['input', 'blur'] },
  ],
  extra_instructions: [{ max: 1000, message: '最多 1000 个字符', trigger: ['input', 'blur'] }],
}

const visible = computed({
  get: () => props.show,
  set: (value: boolean) => emit('update:show', value),
})

function syncDraft(): void {
  const settings = props.settings
  const defaultTemplate =
    props.templates.find((template) => template.is_default) ?? props.templates[0]

  draft.ai_name = settings?.ai_name ?? '小语'
  draft.user_alias = settings?.user_alias ?? '你'
  draft.persona_key = settings?.persona_key ?? defaultTemplate?.key ?? 'warm_companion'
  draft.extra_instructions = settings?.extra_instructions ?? ''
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
  draft.persona_key = template.key
  validationError.value = ''
  void formRef.value?.restoreValidation()
}

async function handleSave(): Promise<void> {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  if (!draft.persona_key) {
    validationError.value = '请选择一个性格模板'
    return
  }
  validationError.value = ''
  emit('save', {
    ai_name: draft.ai_name.trim(),
    user_alias: draft.user_alias.trim(),
    persona_key: draft.persona_key,
    extra_instructions: draft.extra_instructions.trim(),
  })
}

function confirmReset(): void {
  dialog.warning({
    title: '恢复默认 AI 设置',
    content: '当前会话的自称、称呼、性格模板和补充指令都会被恢复为默认值，历史消息不会受影响。',
    positiveText: '恢复默认',
    negativeText: '取消',
    onPositiveClick: () => {
      emit('reset')
    },
  })
}
</script>

<template>
  <NDrawer v-model:show="visible" placement="right" width="min(460px, 100vw)">
    <NDrawerContent title="AI 人格设置" closable :native-scrollbar="false">
      <div class="ai-settings">
        <NAlert type="info" :show-icon="false">
          修改只影响当前会话的下一次 AI 回复，不会改写已经产生的历史消息。
        </NAlert>

        <NForm
          ref="formRef"
          :model="draft"
          :rules="rules"
          label-placement="top"
          :show-require-mark="false"
          @submit.prevent="handleSave"
        >
          <div class="ai-settings__row">
            <NFormItem label="AI 自称" path="ai_name">
              <NInput
                v-model:value="draft.ai_name"
                maxlength="30"
                show-count
                placeholder="例如：小语"
              />
            </NFormItem>

            <NFormItem label="如何称呼你" path="user_alias">
              <NInput
                v-model:value="draft.user_alias"
                maxlength="30"
                show-count
                placeholder="例如：林晓、你、朋友"
              />
            </NFormItem>
          </div>

          <NFormItem label="性格模板">
            <div class="persona-grid" role="radiogroup" aria-label="性格模板">
              <button
                v-for="template in templates"
                :key="template.key"
                type="button"
                role="radio"
                class="persona-card"
                :class="{ 'persona-card--active': draft.persona_key === template.key }"
                :aria-checked="draft.persona_key === template.key"
                @click="selectTemplate(template)"
              >
                <span class="persona-card__header">
                  <span class="persona-card__name">{{ template.name }}</span>
                  <span
                    v-if="draft.persona_key === template.key"
                    class="persona-card__check"
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                </span>
                <span class="persona-card__description">{{ template.description }}</span>
                <span class="persona-card__tags">
                  <NTag
                    v-for="highlight in template.highlights"
                    :key="highlight"
                    size="tiny"
                    :bordered="false"
                  >
                    {{ highlight }}
                  </NTag>
                </span>
              </button>
            </div>
          </NFormItem>

          <NFormItem label="补充指令（可选）" path="extra_instructions">
            <NInput
              v-model:value="draft.extra_instructions"
              type="textarea"
              :autosize="{ minRows: 3, maxRows: 7 }"
              maxlength="1000"
              show-count
              placeholder="例如：回答尽量简洁；涉及步骤时按 1、2、3 列出。"
            />
          </NFormItem>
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
  gap: 20px;
}

.ai-settings__row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.persona-grid {
  display: grid;
  width: 100%;
  gap: 10px;
}

.persona-card {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: flex-start;
  gap: 7px;
  padding: 13px 14px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: 13px;
  background: var(--color-surface-card, #fff);
  color: var(--color-text-primary, #18231d);
  cursor: pointer;
  text-align: left;
  transition:
    border-color 150ms ease,
    background-color 150ms ease,
    box-shadow 150ms ease;
}

.persona-card:hover {
  border-color: var(--color-border-strong, #c9d5cd);
  background: var(--color-surface-subtle, #eef4ef);
}

.persona-card--active {
  border-color: var(--color-brand-primary, #2f7d5b);
  background: rgb(47 125 91 / 5%);
  box-shadow: 0 0 0 2px rgb(47 125 91 / 9%);
}

.persona-card__header {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.persona-card__name {
  font-size: 13px;
  font-weight: 700;
}

.persona-card__check {
  display: grid;
  width: 19px;
  height: 19px;
  place-items: center;
  border-radius: 50%;
  background: var(--color-brand-primary, #2f7d5b);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.persona-card__description {
  color: var(--color-text-secondary, #64736b);
  font-size: 12px;
  line-height: 1.6;
}

.persona-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.ai-settings__footer {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

@media (max-width: 520px) {
  .ai-settings__row {
    grid-template-columns: 1fr;
    gap: 0;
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
