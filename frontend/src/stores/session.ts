import { defineStore } from 'pinia'

import type { User } from '@/types/models'

const TOKEN_STORAGE_KEY = 'sprig_ai_access_token'
const USER_STORAGE_KEY = 'sprig_ai_current_user'

function readToken(): string | null {
  if (typeof window === 'undefined') {
    return null
  }
  return window.localStorage.getItem(TOKEN_STORAGE_KEY)
}

function readUser(): User | null {
  if (typeof window === 'undefined') {
    return null
  }
  const raw = window.localStorage.getItem(USER_STORAGE_KEY)
  if (!raw) {
    return null
  }
  try {
    return JSON.parse(raw) as User
  } catch {
    window.localStorage.removeItem(USER_STORAGE_KEY)
    return null
  }
}

function persistToken(token: string | null): void {
  if (typeof window === 'undefined') {
    return
  }
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token)
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY)
  }
}

function persistUser(user: User | null): void {
  if (typeof window === 'undefined') {
    return
  }
  if (user) {
    window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user))
  } else {
    window.localStorage.removeItem(USER_STORAGE_KEY)
  }
}

/**
 * 当前登录用户和单会话 JWT。
 *
 * 项目采用单账号单会话：后端 user_token 表字段为 user_id、jti、expires_at。
 * 前端没有 refresh token，登录后直接把 JWT 和用户摘要保存到 Pinia，并同步
 * localStorage 用于页面刷新后的登录态恢复。
 *
 * 说明：localStorage 方案实现简单，但需要防范 XSS。当前聊天 Markdown 已禁用原始 HTML
 * 并通过 DOMPurify 过滤；如果后续安全要求提高，可以再切换为 HttpOnly Cookie。
 */
export const useSessionStore = defineStore('session', {
  state: () => ({
    accessToken: readToken(),
    currentUser: readUser(),
  }),
  getters: {
    isAuthenticated: (state) => Boolean(state.accessToken && state.currentUser),
  },
  actions: {
    setSession(accessToken: string, user: User) {
      this.accessToken = accessToken
      this.currentUser = user
      persistToken(accessToken)
      persistUser(user)
    },
    setUser(user: User) {
      this.currentUser = user
      persistUser(user)
    },
    clearSession() {
      this.accessToken = null
      this.currentUser = null
      persistToken(null)
      persistUser(null)
    },
  },
})
