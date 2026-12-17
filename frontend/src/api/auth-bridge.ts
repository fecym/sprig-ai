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
