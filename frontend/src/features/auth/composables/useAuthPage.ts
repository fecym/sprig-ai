/**
 * 登录/注册页的提交状态与错误状态。
 * 这里只调用认证 Service，不直接把请求逻辑写进组件或 Pinia Store。
 */
import { ref } from 'vue'

import { authService } from '@/features/auth/services/auth-service'
import type { LoginPayload, RegisterPayload } from '@/api/auth'
import type { User } from '@/types/models'

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试'
}

export function useAuthPage() {
  const isSubmitting = ref(false)
  const errorMessage = ref('')

  async function login(payload: LoginPayload): Promise<User | null> {
    isSubmitting.value = true
    errorMessage.value = ''
    try {
      return await authService.login(payload)
    } catch (error) {
      errorMessage.value = getErrorMessage(error)
      return null
    } finally {
      isSubmitting.value = false
    }
  }

  async function register(payload: RegisterPayload): Promise<User | null> {
    isSubmitting.value = true
    errorMessage.value = ''
    try {
      return await authService.registerAndLogin(payload)
    } catch (error) {
      errorMessage.value = getErrorMessage(error)
      return null
    } finally {
      isSubmitting.value = false
    }
  }

  function clearError(): void {
    errorMessage.value = ''
  }

  return {
    isSubmitting,
    errorMessage,
    login,
    register,
    clearError,
  }
}
