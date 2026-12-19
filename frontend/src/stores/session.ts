import { defineStore } from 'pinia'

import type { User } from '@/types/models'

/**
 * 只保存跨页面共享的登录摘要。
 *
 * 注意：该 Store 不导入 API 模块，也不负责发起登录或刷新请求；
 * 登录、刷新、退出等业务流程由 features/auth/services 完成后再更新这里的状态。
 */
export const useSessionStore = defineStore('session', {
  state: () => ({
    currentUser: null as User | null,
    isInitialized: false,
  }),
  getters: {
    isAuthenticated: (state) => state.currentUser !== null,
  },
  actions: {
    setUser(user: User) {
      this.currentUser = user
    },
    clearUser() {
      this.currentUser = null
    },
    markInitialized() {
      this.isInitialized = true
    },
  },
})
