/** 创建 AppError 时允许传入的字段。 */
export interface AppErrorOptions {
  /** 前后端统一的业务状态码，可传 ErrorCode 或后续业务模块自定义的数字码。 */
  code: number;
  /** 可以直接展示给接口调用方的业务错误消息。 */
  message: string;
  /** 可选的结构化错误详情，例如字段校验错误列表。 */
  data?: unknown;
}

/**
 * 可预期的业务异常。
 *
 * Service 遇到“数据已存在”“余额不足”等业务结果时直接 throw AppError，
 * 不要 return 错误对象，也不要在这里设置 HTTP status_code。
 * HTTP 状态由全局异常过滤器根据 code 统一映射。
 *
 * 示例：
 *   throw new AppError({
 *     code: ErrorCode.RESOURCE_ALREADY_EXISTS,
 *     message: '同名记录已存在',
 *   });
 */
export class AppError extends Error {
  /** 前端用于分支处理的业务状态码。 */
  readonly code: number;

  /** 错误场景附带的业务详情，不属于错误时为 null。 */
  readonly data: unknown;

  constructor(options: AppErrorOptions) {
    super(options.message);
    this.name = 'AppError';
    this.code = options.code;
    this.data = options.data ?? null;
  }
}
