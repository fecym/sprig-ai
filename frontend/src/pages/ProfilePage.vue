<script setup lang="ts">
import {
  AtSign,
  CalendarDays,
  CircleCheck,
  KeyRound,
  Laptop,
  LogOut,
  Phone,
  Save,
  ShieldCheck,
  UserRound,
} from '@lucide/vue'
import {
  NAlert,
  NButton,
  NForm,
  NFormItem,
  NInput,
  NTag,
  useDialog,
  type FormInst,
  type FormRules,
} from 'naive-ui'
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { useMockApi } from '@/api/config'
import { useProfilePage } from '@/features/profile/composables/useProfilePage'
import { useSessionStore } from '@/stores/session'
import { formatDateTime, getInitials } from '@/utils/format'

const router = useRouter()
const dialog = useDialog()
const sessionStore = useSessionStore()
const { isSaving, isLoggingOut, updateDisplayName, logoutCurrent, logoutAll } = useProfilePage()

const formRef = ref<FormInst | null>(null)
const profileForm = reactive({
  displayName: '',
})

const rules: FormRules = {
  displayName: [
    { required: true, message: '请输入展示名称', trigger: ['input', 'blur'] },
    { max: 50, message: '展示名称不能超过 50 个字符', trigger: ['input', 'blur'] },
  ],
}

const user = computed(() => sessionStore.currentUser)
const displayName = computed(
  () => user.value?.display_name || user.value?.username || user.value?.phone || '用户',
)

watch(
  () => user.value?.display_name,
  (value) => {
    profileForm.displayName = value ?? ''
  },
  { immediate: true },
)

async function handleSaveProfile(): Promise<void> {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  const updated = await updateDisplayName(profileForm.displayName)
  if (updated) {
    sessionStore.setUser(updated)
    profileForm.displayName = updated.display_name
  }
}

function confirmLogout(): void {
  dialog.warning({
    title: '退出当前账号',
    content: '只会退出当前设备上的登录会话，其他设备不受影响。',
    positiveText: '退出登录',
    negativeText: '取消',
    onPositiveClick: async () => {
      await logoutCurrent()
      sessionStore.clearUser()
      await router.replace({ name: 'login' })
    },
  })
}

function confirmLogoutAll(): void {
  dialog.error({
    title: '退出全部设备',
    content: '该账号在所有设备上的登录会话都会立即失效，需要重新登录。',
    positiveText: '退出全部设备',
    negativeText: '取消',
    onPositiveClick: async () => {
      await logoutAll()
      sessionStore.clearUser()
      await router.replace({ name: 'login' })
    },
  })
}
</script>

<template>
  <div class="settings-page">
    <div class="profile-page__inner">
      <header class="profile-header">
        <div>
          <p class="profile-header__eyebrow">ACCOUNT & SECURITY</p>
          <h1 class="profile-header__title">个人设置</h1>
          <p class="profile-header__description">
            查看账号信息、修改展示名称，以及管理当前设备的登录会话。
          </p>
        </div>
      </header>

      <NAlert v-if="useMockApi" type="info" :show-icon="false">
        当前使用前端 Mock 演示数据。业务接口接入后，只需关闭 VITE_USE_MOCKS 即可切换到真实后端。
      </NAlert>

      <div class="profile-grid">
        <section class="profile-card profile-card--summary">
          <div class="profile-summary">
            <div class="profile-summary__avatar" aria-hidden="true">
              {{ getInitials(displayName) }}
            </div>
            <div class="profile-summary__copy">
              <div class="flex flex-wrap items-center gap-2">
                <h2>{{ displayName }}</h2>
                <NTag size="small" type="success" :bordered="false">
                  <template #icon>
                    <CircleCheck :size="12" />
                  </template>
                  {{ user?.status === 'active' ? '账号正常' : '账号不可用' }}
                </NTag>
              </div>
              <p>
                {{ user?.username ? `@${user.username}` : '未设置用户名' }}
                <template v-if="user?.phone"> · {{ user.phone }}</template>
              </p>
            </div>
          </div>

          <dl class="profile-facts">
            <div>
              <dt><AtSign :size="14" /> 用户名</dt>
              <dd>{{ user?.username || '未设置' }}</dd>
            </div>
            <div>
              <dt><Phone :size="14" /> 手机号</dt>
              <dd>{{ user?.phone || '未设置' }}</dd>
            </div>
            <div>
              <dt><CalendarDays :size="14" /> 注册时间</dt>
              <dd>{{ formatDateTime(user?.created_at) || '未知' }}</dd>
            </div>
            <div>
              <dt><UserRound :size="14" /> 用户 ID</dt>
              <dd class="profile-facts__mono">{{ user?.id || '-' }}</dd>
            </div>
          </dl>
        </section>

        <section class="profile-card">
          <div class="profile-card__heading">
            <span class="profile-card__icon"><UserRound :size="18" /></span>
            <div>
              <h2>基础资料</h2>
              <p>展示名称会作为页面中的用户称呼。</p>
            </div>
          </div>

          <NForm
            ref="formRef"
            :model="profileForm"
            :rules="rules"
            label-placement="top"
            :show-require-mark="false"
            @submit.prevent="handleSaveProfile"
          >
            <NFormItem label="展示名称" path="displayName">
              <NInput
                v-model:value="profileForm.displayName"
                maxlength="50"
                show-count
                placeholder="输入展示名称"
                @keyup.enter="handleSaveProfile"
              />
            </NFormItem>

            <NButton type="primary" :loading="isSaving" @click="handleSaveProfile">
              <template #icon>
                <Save :size="15" />
              </template>
              保存修改
            </NButton>
          </NForm>

          <div class="profile-card__divider" />

          <div class="profile-credential-note">
            <KeyRound :size="17" />
            <div>
              <p>登录凭证</p>
              <span>
                当前账号使用 JWT 单点登录。Access Token 仅保存在页面内存，Refresh Token 由 HttpOnly
                Cookie 管理。
              </span>
            </div>
          </div>
        </section>

        <section class="profile-card profile-card--wide">
          <div class="profile-card__heading">
            <span class="profile-card__icon"><ShieldCheck :size="18" /></span>
            <div>
              <h2>登录会话</h2>
              <p>退出后，对应会话中的 JWT 将立即失效。</p>
            </div>
          </div>

          <div class="session-list">
            <div class="session-row">
              <span class="session-row__icon"><Laptop :size="18" /></span>
              <div class="session-row__copy">
                <p>当前设备</p>
                <span>退出后当前页面的 Access Token 和 Refresh Token 都会被清除。</span>
              </div>
              <NButton secondary :loading="isLoggingOut" @click="confirmLogout">
                <template #icon>
                  <LogOut :size="15" />
                </template>
                退出当前账号
              </NButton>
            </div>

            <div class="session-row">
              <span class="session-row__icon session-row__icon--danger">
                <ShieldCheck :size="18" />
              </span>
              <div class="session-row__copy">
                <p>全部设备</p>
                <span>吊销这个账号在所有设备上的登录会话，适合发现账号异常时使用。</span>
              </div>
              <NButton secondary type="error" :loading="isLoggingOut" @click="confirmLogoutAll">
                退出全部设备
              </NButton>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.settings-page {
  min-height: 100%;
  background:
    radial-gradient(circle at 90% 0%, rgb(47 125 91 / 8%), transparent 28%),
    var(--color-surface-page, #f4f7f4);
}

.profile-page__inner {
  display: flex;
  width: min(980px, 100%);
  flex-direction: column;
  gap: 22px;
  margin: 0 auto;
  padding: 38px 24px 64px;
}

.profile-header__eyebrow {
  margin: 0 0 8px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.16em;
}

.profile-header__title {
  margin: 0;
  font-size: clamp(28px, 4vw, 38px);
  letter-spacing: -0.035em;
}

.profile-header__description {
  margin: 12px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 14px;
  line-height: 1.7;
}

.profile-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 18px;
}

.profile-card {
  padding: 22px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background: var(--color-surface-card, #fff);
  box-shadow: 0 8px 28px rgb(24 35 29 / 4%);
}

.profile-card--summary {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 26px;
}

.profile-card--wide {
  grid-column: 1 / -1;
}

.profile-summary {
  display: flex;
  align-items: center;
  gap: 16px;
}

.profile-summary__avatar {
  display: grid;
  width: 66px;
  height: 66px;
  flex: none;
  place-items: center;
  border-radius: 22px;
  background: linear-gradient(145deg, #3b9370, #246349);
  color: #fff;
  font-size: 25px;
  font-weight: 700;
  box-shadow: 0 10px 24px rgb(47 125 91 / 20%);
}

.profile-summary__copy {
  min-width: 0;
}

.profile-summary__copy h2 {
  margin: 0;
  font-size: 22px;
  letter-spacing: -0.02em;
}

.profile-summary__copy p {
  margin: 7px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 12px;
}

.profile-facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px 18px;
  margin: 0;
  padding-top: 18px;
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

.profile-facts div {
  min-width: 0;
}

.profile-facts dt {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-muted, #8a978f);
  font-size: 10px;
}

.profile-facts dd {
  margin: 5px 0 0;
  overflow: hidden;
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-facts__mono {
  font-family: var(--font-mono, monospace);
  font-size: 10px !important;
  font-weight: 500 !important;
}

.profile-card__heading {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-bottom: 18px;
}

.profile-card__icon {
  display: grid;
  width: 38px;
  height: 38px;
  flex: none;
  place-items: center;
  border-radius: 12px;
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.profile-card__heading h2 {
  margin: 0;
  font-size: 16px;
}

.profile-card__heading p {
  margin: 3px 0 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
}

.profile-card__divider {
  height: 1px;
  margin: 22px 0 16px;
  background: var(--color-border-subtle, #dde5df);
}

.profile-credential-note {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  color: var(--color-text-secondary, #64736b);
}

.profile-credential-note svg {
  flex: none;
  margin-top: 1px;
  color: var(--color-brand-primary, #2f7d5b);
}

.profile-credential-note p {
  margin: 0;
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  font-weight: 650;
}

.profile-credential-note span {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  line-height: 1.65;
}

.session-list {
  overflow: hidden;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: 13px;
}

.session-row {
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 15px;
}

.session-row + .session-row {
  border-top: 1px solid var(--color-border-subtle, #dde5df);
}

.session-row__icon {
  display: grid;
  width: 38px;
  height: 38px;
  flex: none;
  place-items: center;
  border-radius: 11px;
  background: var(--color-surface-subtle, #eef4ef);
  color: var(--color-brand-primary, #2f7d5b);
}

.session-row__icon--danger {
  background: rgb(196 75 75 / 9%);
  color: var(--color-error, #c44b4b);
}

.session-row__copy {
  min-width: 0;
  flex: 1;
}

.session-row__copy p {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.session-row__copy span {
  display: block;
  margin-top: 3px;
  color: var(--color-text-secondary, #64736b);
  font-size: 11px;
  line-height: 1.5;
}

@media (max-width: 800px) {
  .profile-page__inner {
    padding: 26px 14px 44px;
  }

  .profile-grid {
    grid-template-columns: 1fr;
  }

  .profile-card--wide {
    grid-column: auto;
  }
}

@media (max-width: 560px) {
  .profile-facts {
    grid-template-columns: 1fr;
  }

  .session-row {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .session-row__copy {
    flex: 1 1 calc(100% - 55px);
  }

  .session-row .n-button {
    margin-left: 51px;
  }
}
</style>
