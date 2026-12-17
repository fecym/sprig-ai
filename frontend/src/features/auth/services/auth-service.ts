import { authApi, type LoginPayload, type RegisterPayload } from '@/api/auth'
import type { User } from '@/types/models'

import { tokenManager } from '../token-manager'

export interface RefreshedSession {
  accessToken: string
  user: User
}

class AuthService {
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
