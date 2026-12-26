/** 模型结束原因对应的前端展示信息。 */
export type FinishReasonTone = 'success' | 'warning' | 'error' | 'info'

export interface FinishReasonMeta {
  /** 标签和提示使用的语义类型。 */
  tone: FinishReasonTone
  /** 面向用户的简短状态名称。 */
  label: string
  /** 解释为什么回复可能为空或不完整。 */
  description: string
  /** 是否属于正常结束；没有记录结束原因时也按正常处理，避免旧数据全部报错。 */
  isNormal: boolean
  /** 是否应该展示异常结束提示。 */
  isAbnormal: boolean
}

const NORMAL_FINISH_REASONS = new Set(['stop', 'end_turn'])

/**
 * 把不同协议返回的 finishReason 归一化成统一的界面语义。
 *
 * Chat Completions 常见值包括 stop、length、content_filter、tool_calls；
 * 这里集中处理，聊天消息、快照列表和快照弹窗就不各自维护一套不一致的判断。
 */
export function getFinishReasonMeta(reason: string | null | undefined): FinishReasonMeta {
  const normalized = typeof reason === 'string' ? reason.trim().toLowerCase() : ''

  if (!normalized) {
    return {
      tone: 'info',
      label: '未记录结束原因',
      description: '模型没有返回结束原因，无法判断本次回复是否完整。',
      isNormal: true,
      isAbnormal: false,
    }
  }

  if (NORMAL_FINISH_REASONS.has(normalized)) {
    return {
      tone: 'success',
      label: '正常结束',
      description: '模型已正常完成本次回复。',
      isNormal: true,
      isAbnormal: false,
    }
  }

  if (normalized === 'length') {
    return {
      tone: 'warning',
      label: '输出达到上限',
      description: '模型生成达到最大 Token 上限，回复被截断，可能没有完整正文。',
      isNormal: false,
      isAbnormal: true,
    }
  }

  if (normalized === 'content_filter') {
    return {
      tone: 'warning',
      label: '内容被过滤',
      description: '模型输出触发了内容过滤，本次回复可能不完整。',
      isNormal: false,
      isAbnormal: true,
    }
  }

  if (normalized === 'tool_calls' || normalized === 'function_call') {
    return {
      tone: 'warning',
      label: '未返回正文',
      description: '模型请求调用工具，当前版本尚未展示工具调用结果。',
      isNormal: false,
      isAbnormal: true,
    }
  }

  if (normalized === 'canceled') {
    return {
      tone: 'warning',
      label: '已停止生成',
      description: '本次回复由用户主动停止。',
      isNormal: false,
      isAbnormal: true,
    }
  }

  if (normalized === 'interrupted') {
    return {
      tone: 'warning',
      label: '生成已中断',
      description: '生成过程被中断，本次回复可能不完整。',
      isNormal: false,
      isAbnormal: true,
    }
  }

  return {
    tone: 'warning',
    label: '异常结束',
    description: `模型以「${reason}」原因结束，本次回复可能不完整。`,
    isNormal: false,
    isAbnormal: true,
  }
}
