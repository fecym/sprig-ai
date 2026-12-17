import { defineStore } from 'pinia'

import type { User } from '@/types/models'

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
