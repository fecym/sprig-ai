<script setup lang="ts">
import { ArrowRight, MessageSquare, ShieldCheck, SlidersHorizontal } from '@lucide/vue'
import {
  NAlert,
  NButton,
  NForm,
  NFormItem,
  NInput,
  type FormInst,
  type FormItemRule,
  type FormRules,
} from 'naive-ui'
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useMockApi } from '@/api/config'
import AppBrand from '@/components/AppBrand.vue'
import { useAuthPage } from '@/features/auth/composables/useAuthPage'
import { useSessionStore } from '@/stores/session'

type AuthMode = 'login' | 'register'

const route = useRoute()
const router = useRouter()
const sessionStore = useSessionStore()
const { isSubmitting, errorMessage, login, register, clearError } = useAuthPage()

const mode = ref<AuthMode>('login')
const loginFormRef = ref<FormInst | null>(null)
const registerFormRef = ref<FormInst | null>(null)

const loginModel = reactive({
  identifier: '',
  password: '',
})

const registerModel = reactive({
  username: '',
  phone: '',
  displayName: '',
  password: '',
  confirmPassword: '',
})

const loginRules: FormRules = {
  identifier: {
    required: true,
    message: '请输入用户名或手机号',
    trigger: ['input', 'blur'],
  },
  password: [
    {
      required: true,
      message: '请输入密码',
      trigger: ['input', 'blur'],
    },
    {
      min: 8,
      message: '密码至少需要 8 个字符',
      trigger: ['input', 'blur'],
    },
  ],
}

const confirmPasswordRule: FormItemRule = {
  validator: (_rule, value: string) => {
    if (!value) {
      return new Error('请再次输入密码')
    }
    if (value !== registerModel.password) {
      return new Error('两次输入的密码不一致')
    }
    return true
  },
  trigger: ['input', 'blur'],
}

const registerRules: FormRules = {
  password: [
    {
      required: true,
      message: '请输入密码',
      trigger: ['input', 'blur'],
    },
    {
      min: 8,
      message: '密码至少需要 8 个字符',
      trigger: ['input', 'blur'],
    },
  ],
  confirmPassword: [confirmPasswordRule],
}

function switchMode(nextMode: AuthMode): void {
  mode.value = nextMode
  clearError()
}

function fillDemoAccount(): void {
  mode.value = 'login'
  loginModel.identifier = 'demo'
  loginModel.password = 'sprig1234'
  clearError()
}

/** 只接受站内相对路径，防止登录后被 redirect 参数带到外部站点。 */
function getRedirectPath(): string {
  const redirect = route.query.redirect
  if (typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')) {
    return redirect
  }
  return '/chat'
}

async function handleLogin(): Promise<void> {
  try {
    await loginFormRef.value?.validate()
  } catch {
    return
  }

  const session = await login({
    username: loginModel.identifier.trim(),
    password: loginModel.password,
  })
  if (!session) {
    return
  }
  sessionStore.setSession(session.access_token, session.user)
  await router.replace(getRedirectPath())
}

async function handleRegister(): Promise<void> {
  try {
    await registerFormRef.value?.validate()
  } catch {
    return
  }

  if (!registerModel.username.trim() && !registerModel.phone.trim()) {
    errorMessage.value = '用户名和手机号至少填写一个'
    return
  }

  const session = await register({
    username: registerModel.username.trim() || undefined,
    phone: registerModel.phone.trim() || undefined,
    password: registerModel.password,
    display_name: registerModel.displayName.trim() || undefined,
  })
  if (!session) {
    return
  }
  sessionStore.setSession(session.access_token, session.user)
  await router.replace('/chat')
}
</script>

<template>
  <div class="auth-page">
    <section class="auth-hero">
      <AppBrand inverted />

      <div class="auth-hero__main">
        <p class="auth-hero__eyebrow">YOUR PERSONAL AI SPACE</p>
        <h1 class="auth-hero__title">让每一次对话，<br />更接近你喜欢的表达。</h1>
        <p class="auth-hero__description">
          独立管理你自己的模型连接，为每个会话设置不同的 AI 人格。简单、清晰，也保留足够的自由度。
        </p>

        <div class="auth-hero__features">
          <div class="auth-feature">
            <span class="auth-feature__icon"><MessageSquare :size="18" /></span>
            <div>
              <p class="auth-feature__title">独立会话人格</p>
              <p class="auth-feature__description">自称、称呼、语气与补充指令按会话保存</p>
            </div>
          </div>
          <div class="auth-feature">
            <span class="auth-feature__icon"><SlidersHorizontal :size="18" /></span>
            <div>
              <p class="auth-feature__title">模型连接自有</p>
              <p class="auth-feature__description">统一记录协议、地址、模型和密钥配置</p>
            </div>
          </div>
          <div class="auth-feature">
            <span class="auth-feature__icon"><ShieldCheck :size="18" /></span>
            <div>
              <p class="auth-feature__title">清晰的账号隔离</p>
              <p class="auth-feature__description">每个用户只访问自己的会话和模型配置</p>
            </div>
          </div>
        </div>
      </div>

      <div class="auth-hero__preview" aria-hidden="true">
        <div class="preview-bubble preview-bubble--user">帮我把这个想法整理得更清楚一点</div>
        <div class="preview-bubble preview-bubble--assistant">
          <span class="preview-bubble__avatar">S</span>
          <div>
            <p>当然。我们先明确目标，再把范围和实现步骤拆开。</p>
            <span class="preview-bubble__meta">温暖陪伴型 · 小芽</span>
          </div>
        </div>
      </div>

      <p class="auth-hero__footer">Sprig AI · 基础聊天应用</p>
    </section>

    <section class="auth-panel">
      <div class="auth-card">
        <div class="auth-card__heading">
          <p class="auth-card__eyebrow">欢迎使用 Sprig AI</p>
          <h2>{{ mode === 'login' ? '登录你的账号' : '创建一个新账号' }}</h2>
          <p>
            {{
              mode === 'login'
                ? '使用用户名或手机号继续你的对话'
                : '用户名和手机号至少填写一个，之后任一方式都可登录'
            }}
          </p>
        </div>

        <div class="auth-tabs" role="tablist" aria-label="登录或注册">
          <button
            type="button"
            class="auth-tab"
            :class="{ 'auth-tab--active': mode === 'login' }"
            role="tab"
            :aria-selected="mode === 'login'"
            @click="switchMode('login')"
          >
            登录
          </button>
          <button
            type="button"
            class="auth-tab"
            :class="{ 'auth-tab--active': mode === 'register' }"
            role="tab"
            :aria-selected="mode === 'register'"
            @click="switchMode('register')"
          >
            注册
          </button>
        </div>

        <n-alert v-if="errorMessage" type="error" :show-icon="false" class="auth-card__alert">
          {{ errorMessage }}
        </n-alert>

        <n-form
          v-if="mode === 'login'"
          ref="loginFormRef"
          :model="loginModel"
          :rules="loginRules"
          label-placement="top"
          :show-require-mark="false"
          @submit.prevent="handleLogin"
        >
          <n-form-item label="用户名或手机号" path="identifier">
            <n-input
              v-model:value="loginModel.identifier"
              size="large"
              placeholder="请输入用户名或手机号"
              :input-props="{ autocomplete: 'username' }"
              @update:value="clearError"
            />
          </n-form-item>

          <n-form-item label="密码" path="password">
            <n-input
              v-model:value="loginModel.password"
              size="large"
              type="password"
              show-password-on="click"
              placeholder="请输入密码"
              :input-props="{ autocomplete: 'current-password' }"
              @update:value="clearError"
              @keyup.enter="handleLogin"
            />
          </n-form-item>

          <n-button
            type="primary"
            size="large"
            block
            :loading="isSubmitting"
            class="auth-submit"
            @click="handleLogin"
          >
            登录
            <template #icon>
              <ArrowRight :size="17" />
            </template>
          </n-button>
        </n-form>

        <n-form
          v-else
          ref="registerFormRef"
          :model="registerModel"
          :rules="registerRules"
          label-placement="top"
          :show-require-mark="false"
          @submit.prevent="handleRegister"
        >
          <div class="auth-form-grid">
            <n-form-item label="用户名（可选）" path="username">
              <n-input
                v-model:value="registerModel.username"
                placeholder="用于登录，全局唯一"
                :input-props="{ autocomplete: 'username' }"
                @update:value="clearError"
              />
            </n-form-item>
            <n-form-item label="手机号（可选）" path="phone">
              <n-input
                v-model:value="registerModel.phone"
                placeholder="例如 13800138000"
                :input-props="{ autocomplete: 'tel' }"
                @update:value="clearError"
              />
            </n-form-item>
          </div>

          <n-form-item label="展示名称（可选）" path="displayName">
            <n-input
              v-model:value="registerModel.displayName"
              placeholder="AI 如何称呼你，也可以稍后修改"
              :input-props="{ autocomplete: 'nickname' }"
              @update:value="clearError"
            />
          </n-form-item>

          <n-form-item label="密码" path="password">
            <n-input
              v-model:value="registerModel.password"
              type="password"
              show-password-on="click"
              placeholder="至少 8 个字符"
              :input-props="{ autocomplete: 'new-password' }"
              @update:value="clearError"
            />
          </n-form-item>

          <n-form-item label="确认密码" path="confirmPassword">
            <n-input
              v-model:value="registerModel.confirmPassword"
              type="password"
              show-password-on="click"
              placeholder="请再次输入密码"
              :input-props="{ autocomplete: 'new-password' }"
              @update:value="clearError"
              @keyup.enter="handleRegister"
            />
          </n-form-item>

          <n-button
            type="primary"
            size="large"
            block
            :loading="isSubmitting"
            class="auth-submit"
            @click="handleRegister"
          >
            注册并进入
            <template #icon>
              <ArrowRight :size="17" />
            </template>
          </n-button>
        </n-form>

        <div v-if="useMockApi" class="demo-account">
          <div>
            <p class="demo-account__title">前端演示模式</p>
            <p class="demo-account__description">账号：demo / 密码：sprig1234</p>
          </div>
          <n-button size="small" secondary @click="fillDemoAccount">填入账号</n-button>
        </div>

        <p class="auth-card__footnote">登录即表示你同意仅将本应用用于合法、合规的对话场景。</p>
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
.auth-page {
  display: grid;
  min-height: 100dvh;
  grid-template-columns: minmax(420px, 1.08fr) minmax(420px, 0.92fr);
  background: var(--color-surface-page, #f4f7f4);
}

.auth-hero {
  position: relative;
  display: flex;
  min-height: 100dvh;
  flex-direction: column;
  justify-content: space-between;
  overflow: hidden;
  padding: 42px clamp(32px, 5vw, 72px);
  background:
    radial-gradient(circle at 85% 12%, rgb(132 216 173 / 20%), transparent 28%),
    linear-gradient(145deg, #163d2e 0%, #1f5a43 53%, #286f52 100%);
  color: #fff;
}

.auth-hero::before,
.auth-hero::after {
  position: absolute;
  border-radius: 999px;
  content: '';
  pointer-events: none;
}

.auth-hero::before {
  right: -160px;
  bottom: 120px;
  width: 360px;
  height: 360px;
  border: 1px solid rgb(255 255 255 / 12%);
}

.auth-hero::after {
  right: -80px;
  bottom: 200px;
  width: 200px;
  height: 200px;
  border: 1px solid rgb(255 255 255 / 10%);
}

.auth-hero__main {
  position: relative;
  z-index: 1;
  max-width: 590px;
  padding: 48px 0 28px;
}

.auth-hero__eyebrow {
  margin: 0 0 18px;
  color: rgb(255 255 255 / 66%);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.18em;
}

.auth-hero__title {
  margin: 0;
  font-size: clamp(38px, 4.8vw, 64px);
  font-weight: 680;
  line-height: 1.14;
  letter-spacing: -0.04em;
}

.auth-hero__description {
  max-width: 500px;
  margin: 24px 0 0;
  color: rgb(255 255 255 / 72%);
  font-size: 16px;
  line-height: 1.85;
}

.auth-hero__features {
  display: grid;
  gap: 16px;
  margin-top: 38px;
}

.auth-feature {
  display: flex;
  align-items: flex-start;
  gap: 13px;
}

.auth-feature__icon {
  display: inline-grid;
  width: 38px;
  height: 38px;
  flex: none;
  place-items: center;
  border: 1px solid rgb(255 255 255 / 14%);
  border-radius: 12px;
  background: rgb(255 255 255 / 10%);
}

.auth-feature__title {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
}

.auth-feature__description {
  margin: 3px 0 0;
  color: rgb(255 255 255 / 58%);
  font-size: 12px;
}

.auth-hero__preview {
  position: relative;
  z-index: 1;
  display: grid;
  max-width: 510px;
  gap: 10px;
  margin-top: 12px;
}

.preview-bubble {
  width: fit-content;
  max-width: 88%;
  border-radius: 16px;
  font-size: 13px;
  line-height: 1.65;
  backdrop-filter: blur(14px);
}

.preview-bubble--user {
  justify-self: end;
  padding: 11px 15px;
  border-bottom-right-radius: 5px;
  background: rgb(255 255 255 / 92%);
  color: #1f352a;
}

.preview-bubble--assistant {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 13px 15px;
  border: 1px solid rgb(255 255 255 / 13%);
  border-bottom-left-radius: 5px;
  background: rgb(255 255 255 / 9%);
  color: rgb(255 255 255 / 86%);
}

.preview-bubble__avatar {
  display: grid;
  width: 30px;
  height: 30px;
  flex: none;
  place-items: center;
  border-radius: 10px;
  background: rgb(255 255 255 / 16%);
  font-size: 12px;
  font-weight: 700;
}

.preview-bubble__meta {
  display: block;
  margin-top: 5px;
  color: rgb(255 255 255 / 45%);
  font-size: 11px;
}

.auth-hero__footer {
  position: relative;
  z-index: 1;
  margin: 28px 0 0;
  color: rgb(255 255 255 / 42%);
  font-size: 12px;
}

.auth-panel {
  display: grid;
  min-height: 100dvh;
  place-items: center;
  padding: 36px clamp(24px, 5vw, 72px);
}

.auth-card {
  width: min(100%, 448px);
  padding: 38px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-xl, 24px);
  background: var(--color-surface-card, #fff);
  box-shadow: var(--shadow-card, 0 14px 40px rgb(24 35 29 / 8%));
}

.auth-card__heading h2 {
  margin: 8px 0 8px;
  font-size: 28px;
  line-height: 1.25;
  letter-spacing: -0.025em;
}

.auth-card__heading p {
  margin: 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 13px;
  line-height: 1.65;
}

.auth-card__eyebrow {
  color: var(--color-brand-primary, #2f7d5b) !important;
  font-size: 12px !important;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.auth-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  margin: 26px 0 22px;
  padding: 4px;
  border-radius: 12px;
  background: var(--color-surface-subtle, #eef4ef);
}

.auth-tab {
  padding: 9px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--color-text-secondary, #64736b);
  cursor: pointer;
  font-weight: 600;
  transition:
    background-color 150ms ease,
    color 150ms ease,
    box-shadow 150ms ease;
}

.auth-tab--active {
  background: #fff;
  color: var(--color-text-primary, #18231d);
  box-shadow: 0 3px 10px rgb(24 35 29 / 8%);
}

.auth-card__alert {
  margin-bottom: 18px;
}

.auth-form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.auth-submit {
  margin-top: 4px;
  font-weight: 650;
}

.demo-account {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 22px;
  padding: 13px 14px;
  border: 1px dashed var(--color-border-strong, #c9d5cd);
  border-radius: 12px;
  background: var(--color-surface-page, #f4f7f4);
}

.demo-account__title {
  margin: 0;
  color: var(--color-text-primary, #18231d);
  font-size: 12px;
  font-weight: 650;
}

.demo-account__description {
  margin: 3px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 11px;
}

.auth-card__footnote {
  margin: 22px 0 0;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
  line-height: 1.6;
  text-align: center;
}

@media (max-width: 960px) {
  .auth-page {
    display: block;
  }

  .auth-hero {
    display: none;
  }

  .auth-panel {
    min-height: 100dvh;
    padding: 24px 16px;
  }

  .auth-card {
    padding: 28px 22px;
  }
}

@media (max-width: 520px) {
  .auth-form-grid {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
