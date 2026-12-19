import type { AuthSession, User } from '@/types/models'

import { request, requestData } from './http'

export interface LoginPayload {
  identifier: string
  password: string
}

export interface RegisterPayload {
  username?: string
  phone?: string
  password: string
  display_name?: string
}

export const authApi = {
  register(payload: RegisterPayload): Promise<User> {
    return requestData<User>('auth/register', {
      method: 'POST',
      json: payload,
      auth: false,
      retryOnUnauthorized: false,
    })
  },

  login(payload: LoginPayload): Promise<AuthSession> {
    return requestData<AuthSession>('auth/login', {
      method: 'POST',
      json: payload,
      auth: false,
      retryOnUnauthorized: false,
    })
  },

  /** 读取 HttpOnly Refresh Cookie，返回新的 Access Token 和用户摘要。 */
  refresh(): Promise<AuthSession> {
    return requestData<AuthSession>('auth/refresh', {
      method: 'POST',
      auth: false,
      retryOnUnauthorized: false,
    })
  },

  async logout(): Promise<void> {
    await request<null>('auth/logout', {
      method: 'POST',
      retryOnUnauthorized: false,
    })
  },

  async logoutAll(): Promise<void> {
    await request<null>('auth/logout-all', {
      method: 'POST',
      retryOnUnauthorized: false,
    })
  },

  me(): Promise<User> {
    return requestData<User>('auth/me')
  },
}
