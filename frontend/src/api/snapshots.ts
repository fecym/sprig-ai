import { requestData } from './http'
import type { MessageSnapshotListItem, Paginated } from '@/types/models'

export interface SnapshotListOptions {
  /** 上一页返回的游标；首页不传。游标格式由后端决定，前端只原样回传。 */
  cursor?: string | null
  /** 单页数量，默认由页面层传入 20。 */
  limit?: number
}

/**
 * 消息快照只读接口。
 *
 * 快照由后端在助手回复生成过程中自动维护，前端只负责分页读取：
 * - 列表接口返回快照字段以及关联后的会话标题、消息摘要和消息状态；
 * - 详情接口复用 messagesApi.getSnapshot(conversationId, messageId)；
 * - 这里不提供创建、修改或删除快照的方法，避免把后端生命周期职责带到前端。
 */
export const snapshotsApi = {
  /** 分页查询当前用户的快照列表，后端按快照创建时间倒序返回。 */
  list(options: SnapshotListOptions = {}): Promise<Paginated<MessageSnapshotListItem>> {
    const search = new URLSearchParams()
    if (options.cursor) {
      search.set('cursor', options.cursor)
    }
    if (options.limit) {
      search.set('limit', String(options.limit))
    }
    const query = search.toString()
    const suffix = query ? `?${query}` : ''
    return requestData<Paginated<MessageSnapshotListItem>>(`message-snapshots${suffix}`)
  },
}
