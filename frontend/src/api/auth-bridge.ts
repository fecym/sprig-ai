/**
 * API 层与认证模块之间的桥接器。
 *
 * http.ts / stream.ts 不直接导入 Pinia 或 Router，避免循环依赖；
 * 应用启动时由 bootstrap.ts 注入 token 读取、刷新和过期回调。
 */
export interface AuthBridge {
  getAccessToken: () => string | null
  refreshAccessToken: () => Promise<string | null>
  onAuthExpired: () => void
}

let authBridge: AuthBridge = {
  getAccessToken: () => null,
  refreshAccessToken: async () => null,
  onAuthExpired: () => undefined,
}

export function configureAuthBridge(nextBridge: Partial<AuthBridge>): void {
  authBridge = { ...authBridge, ...nextBridge }
}

export function getAuthBridge(): AuthBridge {
  return authBridge
}
