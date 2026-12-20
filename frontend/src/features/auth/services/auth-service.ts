import { authApi, type LoginPayload, type RegisterPayload } from '@/api/auth'
import type { AuthSession } from '@/types/models'

/**
 * 认证业务服务。
 *
 * 单账号单会话模式下没有 refresh token：
 * - 登录返回唯一 access token；
 * - token 由调用方写入 session store；
 * - 401/过期/被新登录替换时，由 API 层回调清理 store 并跳转登录页。
 */
class AuthService {
  async registerAndLogin(payload: RegisterPayload): Promise<AuthSession> {
    await authApi.register(payload)
    // 注册后自动登录：后端登录字段统一叫 username，值优先用用户名，没有用户名时用手机号。
    const loginName = payload.username?.trim() || payload.phone?.trim() || ''
    return this.login({ username: loginName, password: payload.password })
  }

  async login(payload: LoginPayload): Promise<AuthSession> {
    return authApi.login(payload)
  }

  async logout(): Promise<void> {
    await authApi.logout()
  }
}

export const authService = new AuthService()
