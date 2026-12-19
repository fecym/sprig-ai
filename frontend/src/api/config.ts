// 所有 API 模块共用同一个前缀，避免路径散落在页面和组件中。
export const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/+$/, '')

// 开发环境默认使用 Mock；生产构建未设置 VITE_USE_MOCKS 时会自动关闭。
export const useMockApi = import.meta.env.VITE_USE_MOCKS === 'true'

export function buildApiUrl(path: string): string {
  return `${apiBaseUrl}/${path.replace(/^\/+/, '')}`
}
