import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'

import { configureAuthBridge } from '@/api/auth-bridge'
import { authService } from '@/features/auth/services/auth-service'
import { tokenManager } from '@/features/auth/token-manager'
import { useSessionStore } from '@/stores/session'

export async function initializeApplication(pinia: Pinia, router: Router): Promise<void> {
  const sessionStore = useSessionStore(pinia)

  configureAuthBridge({
    getAccessToken: () => tokenManager.getAccessToken(),
    refreshAccessToken: async () => {
      const session = await authService.refreshSession()
      if (!session) {
        return null
      }
      sessionStore.setUser(session.user)
      return session.accessToken
    },
    onAuthExpired: () => {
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
