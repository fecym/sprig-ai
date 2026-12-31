import { ErrorCode } from '../errors/error-code';

/**
 * 前后端统一响应结构。
 *
 * - code：业务状态码，0 表示成功；
 * - message：可展示的结果或错误说明；
 * - data：业务数据；失败时通常为 null，开发环境可能携带调试信息。
 */
export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T | null;
}

/** 创建一个统一成功响应，供需要手工控制响应的特殊场景使用。 */
export function createSuccessResponse<T>(
  data: T | null = null,
  message = 'success',
): ApiResponse<T> {
  return {
    code: ErrorCode.SUCCESS,
    message,
    data,
  };
}

/** 判断一个值是否已经是统一响应结构，防止 ResponseInterceptor 重复包装。 */
export function isApiResponse(value: unknown): value is ApiResponse {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'number' &&
    typeof candidate.message === 'string' &&
    Object.prototype.hasOwnProperty.call(candidate, 'data')
  );
}
