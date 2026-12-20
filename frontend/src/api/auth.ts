import type { AuthSession, User } from '@/types/models'

import { request, requestData } from './http'

export interface LoginPayload {
  /** 后端登录参数字段固定为 username，值可以是用户名或手机号。 */
  username: string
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
    })
  },

  /**
   * 单会话登录：
   * 后端会先替换该用户的 user_token(jti, expires_at)，再返回唯一的 access token。
   * 没有 refresh token，前端只需要保存 access token 和用户摘要。
   */
  login(payload: LoginPayload): Promise<AuthSession> {
    return requestData<AuthSession>('auth/login', {
      method: 'POST',
      json: payload,
      auth: false,
    })
  },

  /** 退出当前单会话，后端清理 user_token 行。 */
  async logout(): Promise<void> {
    await request<null>('auth/logout', {
      method: 'POST',
    })
  },
}
