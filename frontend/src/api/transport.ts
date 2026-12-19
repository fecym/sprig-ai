import { useMockApi } from './config'

/**
 * 统一请求出口。
 *
 * Mock 服务只在开启 VITE_USE_MOCKS 时动态加载，生产构建不会把它放进首屏包；
 * 切换真实后端时，业务 API 模块和页面代码都不需要修改。
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  if (useMockApi) {
    const { mockFetch } = await import('@/mocks/server')
    return mockFetch(url, init)
  }

  return fetch(url, init)
}
