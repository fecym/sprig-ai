<script setup lang="ts">
import { ChevronDown, History, LogOut, MessageSquare, Server, User } from '@lucide/vue'
import { NAvatar, NDropdown, type DropdownOption } from 'naive-ui'
import { computed, h } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'

import AppBrand from '@/components/AppBrand.vue'
import { authService } from '@/features/auth/services/auth-service'
import { useSessionStore } from '@/stores/session'
import { getInitials } from '@/utils/format'

const route = useRoute()
const router = useRouter()
const sessionStore = useSessionStore()

const displayName = computed(
  () => sessionStore.currentUser?.displayName || sessionStore.currentUser?.username || '用户',
)

const isChatActive = computed(() => route.name === 'chat')
const isLLMConfigActive = computed(() => route.name === 'llm-settings')
// 快照列表和详情都属于“查看快照”模块，进入详情后仍保持顶部导航高亮。
const isSnapshotActive = computed(
  () => route.name === 'snapshot-list' || route.name === 'message-snapshot',
)

const userOptions: DropdownOption[] = [
  {
    label: '个人设置',
    key: 'profile',
    icon: () => h(User, { size: 16 }),
  },
  {
    type: 'divider',
    key: 'divider',
  },
  {
    label: '退出登录',
    key: 'logout',
    icon: () => h(LogOut, { size: 16 }),
  },
]

async function handleUserAction(key: string): Promise<void> {
  if (key === 'profile') {
    await router.push({ name: 'profile' })
    return
  }

  if (key === 'logout') {
    try {
      await authService.logout()
    } catch {
      // Local session is still cleared if the server session has already expired.
    } finally {
      // 服务端会话可能已经过期，但前端仍应清理本地状态并回到登录页。
      sessionStore.clearSession()
      await router.replace({ name: 'login' })
    }
  }
}
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <div class="app-header__left">
        <RouterLink :to="{ name: 'chat' }" class="app-header__brand" aria-label="回到聊天">
          <AppBrand />
        </RouterLink>

        <nav class="app-nav" aria-label="主导航">
          <RouterLink
            :to="{ name: 'chat' }"
            class="app-nav__link"
            :class="{ 'app-nav__link--active': isChatActive }"
          >
            <MessageSquare :size="16" />
            <span>聊天</span>
          </RouterLink>
          <RouterLink
            :to="{ name: 'llm-settings' }"
            class="app-nav__link"
            :class="{ 'app-nav__link--active': isLLMConfigActive }"
          >
            <Server :size="16" />
            <span>模型配置</span>
          </RouterLink>
          <RouterLink
            :to="{ name: 'snapshot-list' }"
            class="app-nav__link"
            :class="{ 'app-nav__link--active': isSnapshotActive }"
          >
            <History :size="16" />
            <span>查看快照</span>
          </RouterLink>
        </nav>
      </div>

      <NDropdown
        trigger="click"
        placement="bottom-end"
        :options="userOptions"
        @select="handleUserAction"
      >
        <button type="button" class="user-trigger">
          <NAvatar round :size="30" :style="{ backgroundColor: '#dff1e7', color: '#246349' }">
            {{ getInitials(displayName) }}
          </NAvatar>
          <span class="user-trigger__name">{{ displayName }}</span>
          <ChevronDown :size="15" class="user-trigger__chevron" />
        </button>
      </NDropdown>
    </header>

    <main class="app-shell__content">
      <RouterView v-slot="{ Component }">
        <Transition name="page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
  </div>
</template>

<style scoped lang="scss">
.app-shell {
  display: flex;
  height: 100dvh;
  flex-direction: column;
  overflow: hidden;
  background: var(--color-surface-page, #f4f7f4);
}

.app-header {
  z-index: 20;
  display: flex;
  height: var(--app-header-height, 64px);
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 0 24px;
  border-bottom: 1px solid var(--color-border-subtle, #dde5df);
  background: rgb(255 255 255 / 88%);
  backdrop-filter: blur(18px);
}

.app-header__left {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 28px;
}

.app-header__brand {
  flex: none;
}

.app-nav {
  display: flex;
  align-items: center;
  gap: 4px;
}

.app-nav__link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 12px;
  border-radius: 10px;
  color: var(--color-text-secondary, #64736b);
  font-size: 13px;
  font-weight: 600;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.app-nav__link:hover {
  background: var(--color-surface-subtle, #eef4ef);
  color: var(--color-text-primary, #18231d);
}

.app-nav__link--active {
  background: var(--color-brand-soft, #e5f2eb);
  color: var(--color-brand-primary, #2f7d5b);
}

.user-trigger {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 5px 7px 5px 5px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--color-text-primary, #18231d);
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}

.user-trigger:hover {
  border-color: var(--color-border-subtle, #dde5df);
  background: var(--color-surface-subtle, #eef4ef);
}

.user-trigger__name {
  max-width: 120px;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-trigger__chevron {
  color: var(--color-text-muted, #8a978f);
}

.app-shell__content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

@media (max-width: 760px) {
  .app-header {
    padding: 0 12px;
  }

  .app-header__left {
    gap: 10px;
  }

  .app-header :deep(.app-brand__copy) {
    display: none;
  }

  .app-nav__link {
    padding: 8px;
  }

  .app-nav__link span,
  .user-trigger__name,
  .user-trigger__chevron {
    display: none;
  }

  .user-trigger {
    padding: 3px;
  }
}
</style>
