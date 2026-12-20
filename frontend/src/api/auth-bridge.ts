/**
 * API 层与上层路由之间的最小认证失效回调。
 *
 * token 直接由 API 层从 session store 读取；
 * 401 失效时通过 onAuthExpired 回调通知启动层清理 store 并跳转登录页。
 */
export interface AuthBridge {
  onAuthExpired: () => void
}

const noopAuthBridge: AuthBridge = {
  onAuthExpired: () => undefined,
}

let authBridge: AuthBridge = noopAuthBridge

export function configureAuthBridge(nextBridge: Partial<AuthBridge>): void {
  authBridge = { ...authBridge, ...nextBridge }
}

export function getAuthBridge(): AuthBridge {
  return authBridge
}
