import { useMockApi } from './config'

export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  if (useMockApi) {
    const { mockFetch } = await import('@/mocks/server')
    return mockFetch(url, init)
  }

  return fetch(url, init)
}
