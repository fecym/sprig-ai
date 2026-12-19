/**
 * Access Token 只保存在当前页面的内存中。
 *
 * 不写入 localStorage/sessionStorage，降低 XSS 窃取长期凭证的风险；
 * 页面刷新后由 Refresh Cookie 调用后端刷新接口恢复 Access Token。
 */
let accessToken: string | null = null

export const tokenManager = {
  getAccessToken(): string | null {
    return accessToken
  },

  setAccessToken(token: string): void {
    accessToken = token
  },

  clear(): void {
    accessToken = null
  },
}
