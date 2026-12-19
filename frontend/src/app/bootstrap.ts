import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'

import { configureAuthBridge } from '@/api/auth-bridge'
import { authService } from '@/features/auth/services/auth-service'
import { tokenManager } from '@/features/auth/token-manager'
import { useSessionStore } from '@/stores/session'

/**
 * 应用启动时完成两件事：
 * 1. 把认证能力注入 API 层，供 http.ts / stream.ts 在 401 时刷新 Token；
 * 2. 在挂载路由前尝试恢复登录态，避免路由守卫误判为未登录。
 */
export async function initializeApplication(pinia: Pinia, router: Router): Promise<void> {
  const sessionStore = useSessionStore(pinia)

  configureAuthBridge({
    getAccessToken: () => tokenManager.getAccessToken(),
    refreshAccessToken: async () => {
      // refreshSession 内部做了单飞控制，成功后同步更新当前用户摘要。
      const session = await authService.refreshSession()
      if (!session) {
        return null
      }
      sessionStore.setUser(session.user)
      return session.accessToken
    },
    onAuthExpired: () => {
      // API 层不直接依赖 Router/Pinia，通过该回调完成全局登录态清理。
      tokenManager.clear()
      sessionStore.clearUser()
      const currentRoute = router.currentRoute.value
      if (currentRoute.name !== 'login') {
        void router.replace({
          name: 'login',
          query: { redirect: currentRoute.fullPath },
        })
      }
    },
  })

  const restoredUser = await authService.restoreSession()
  if (restoredUser) {
    sessionStore.setUser(restoredUser)
  }
  sessionStore.markInitialized()
}
