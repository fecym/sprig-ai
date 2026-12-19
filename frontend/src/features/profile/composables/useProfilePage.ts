/**
 * 个人设置页的保存与退出流程。
 * 退出接口即使因会话过期失败，认证 Service 也会清理内存 Token，调用方继续完成本地退出。
 */
import { useMessage } from 'naive-ui'
import { ref } from 'vue'

import { usersApi } from '@/api/users'
import { authService } from '@/features/auth/services/auth-service'
import type { User } from '@/types/models'
import { getErrorMessage } from '@/utils/error'

export function useProfilePage() {
  const toast = useMessage()
  const isSaving = ref(false)
  const isLoggingOut = ref(false)

  async function updateDisplayName(displayName: string): Promise<User | null> {
    isSaving.value = true
    try {
      const user = await usersApi.updateMe({ display_name: displayName.trim() })
      toast.success('个人资料已更新')
      return user
    } catch (error) {
      toast.error(getErrorMessage(error, '保存个人资料失败'))
      return null
    } finally {
      isSaving.value = false
    }
  }

  async function logoutCurrent(): Promise<void> {
    isLoggingOut.value = true
    try {
      await authService.logout()
    } catch {
      // Local logout should still succeed when the session has already expired.
    } finally {
      isLoggingOut.value = false
    }
  }

  async function logoutAll(): Promise<void> {
    isLoggingOut.value = true
    try {
      await authService.logoutAll()
    } catch {
      // Local logout should still succeed when the session has already expired.
    } finally {
      isLoggingOut.value = false
    }
  }

  return {
    isSaving,
    isLoggingOut,
    updateDisplayName,
    logoutCurrent,
    logoutAll,
  }
}
