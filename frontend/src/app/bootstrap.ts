import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'

import { configureAuthBridge } from '@/api/auth-bridge'
import { useSessionStore } from '@/stores/session'

/**
 * 应用启动时注册认证失效回调。
 *
 * 单会话 token 由 Pinia 从 localStorage 同步初始化；不需要请求刷新接口或查询 token 接口。
 * 任意受保护请求返回 401 时，在这里统一清理登录态并回到登录页。
 */
export function initializeApplication(pinia: Pinia, router: Router): void {
  const sessionStore = useSessionStore(pinia)

  configureAuthBridge({
    onAuthExpired: () => {
      // token 已失效（过期、退出或另一设备重新登录），清理本地 store 和 localStorage。
      sessionStore.clearSession()
      const currentRoute = router.currentRoute.value
      if (currentRoute.name !== 'login') {
        void router.replace({
          name: 'login',
          query: { redirect: currentRoute.fullPath },
        })
      }
    },
  })
}
