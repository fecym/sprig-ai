import { authApi, type LoginPayload, type RegisterPayload } from '@/api/auth'
import type { User } from '@/types/models'

import { tokenManager } from '../token-manager'

export interface RefreshedSession {
  accessToken: string
  user: User
}

/**
 * 认证业务服务。
 *
 * 该模块不导入 Pinia 或 Vue 组件，只负责调用 API、维护内存 Token 和控制刷新单飞；
 * 当前用户摘要由调用方在成功后写入 Session Store。
 */
class AuthService {
  /**
   * 多个并发请求同时遇到 401 时，只允许发起一次 refresh 请求；
   * 其他请求复用同一个 Promise，避免 Refresh Cookie 并发失效。
   */
  private refreshInFlight: Promise<RefreshedSession | null> | null = null

  async register(payload: RegisterPayload): Promise<User> {
    return authApi.register(payload)
  }

  async registerAndLogin(payload: RegisterPayload): Promise<User> {
    await authApi.register(payload)
    const identifier = payload.username?.trim() || payload.phone?.trim() || ''
    return this.login({ identifier, password: payload.password })
  }

  async login(payload: LoginPayload): Promise<User> {
    const session = await authApi.login(payload)
    tokenManager.setAccessToken(session.access_token)
    return session.user
  }

  /** 页面启动时尝试用 Refresh Cookie 恢复登录态。 */
  async restoreSession(): Promise<User | null> {
    const session = await this.refreshSession()
    return session?.user ?? null
  }

  refreshSession(): Promise<RefreshedSession | null> {
    if (this.refreshInFlight) {
      return this.refreshInFlight
    }

    this.refreshInFlight = (async () => {
      try {
        const session = await authApi.refresh()
        tokenManager.setAccessToken(session.access_token)
        return {
          accessToken: session.access_token,
          user: session.user,
        }
      } catch {
        // 刷新接口 401 属于正常“未登录”场景，不向页面抛全局错误。
        tokenManager.clear()
        return null
      } finally {
        this.refreshInFlight = null
      }
    })()

    return this.refreshInFlight
  }

  async logout(): Promise<void> {
    try {
      await authApi.logout()
    } finally {
      // 即使服务端会话已经失效，也要清理本地内存中的 Access Token。
      tokenManager.clear()
    }
  }

  async logoutAll(): Promise<void> {
    try {
      await authApi.logoutAll()
    } finally {
      tokenManager.clear()
    }
  }
}

export const authService = new AuthService()
