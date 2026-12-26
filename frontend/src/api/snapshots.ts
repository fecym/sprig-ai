import { requestData } from './http'
import type { MessageSnapshot, MessageSnapshotListItem, PageResult } from '@/types/models'

export interface SnapshotListParams {
  /** 页码，从 1 开始。 */
  page?: number
  /** 每页数量，由页面层传入。 */
  size?: number
}

/**
 * 消息快照只读接口。
 *
 * 快照列表使用传统页码分页：请求参数为 page、size，响应结构为 { total, list }。
 * 快照详情只按全局唯一的 messageId 查询，不需要 conversationId。
 * 这里不提供创建、修改或删除快照的方法，快照生命周期完全由后端维护。
 */
export const snapshotsApi = {
  /** 分页查询当前用户的快照列表，后端按快照创建时间倒序返回。 */
  list(options: SnapshotListParams = {}): Promise<PageResult<MessageSnapshotListItem>> {
    const search = new URLSearchParams()
    search.set('page', String(options.page ?? 1))
    search.set('size', String(options.size ?? 20))
    return requestData<PageResult<MessageSnapshotListItem>>(
      `message-snapshots?${search.toString()}`,
    )
  },

  /**
   * 查询单条助手消息的快照详情。
   *
   * 快照与助手消息一一对应，messageId 已经可以全局定位记录；
   * 会话归属由后端根据 messageId 反查并校验，前端不需要额外传 conversationId。
   */
  get(messageId: string): Promise<MessageSnapshot> {
    return requestData<MessageSnapshot>(`message-snapshots/${encodeURIComponent(messageId)}`)
  },
}
