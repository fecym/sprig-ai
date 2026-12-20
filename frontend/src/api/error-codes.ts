/**
 * 前后端统一的业务状态码。
 *
 * 接口响应统一为 `{ code, message, data }`：
 * - code === 0 表示成功；
 * - 正数业务码与后端 ErrorCode 保持一致；
 * - 负数表示前端本地产生的异常，不会由后端返回。
 *
 * 通用业务状态码优先使用，只有通用语义无法表达时才增加业务专属码。
 */
export const ErrorCode = {
  SUCCESS: 0, // 请求成功，HTTP 状态由具体接口决定

  // 10xxx：通用业务状态码
  VALIDATION_ERROR: 10000, // 参数或业务字段校验失败，通常 HTTP 422
  RESOURCE_NOT_FOUND: 10001, // 数据不存在，通常 HTTP 404
  RESOURCE_ALREADY_EXISTS: 10002, // 创建时数据已存在，通常 HTTP 409
  RESOURCE_IN_USE: 10003, // 数据仍被引用，不能删除，通常 HTTP 409
  RESOURCE_CONFLICT: 10004, // 一般性资源冲突，通常 HTTP 409
  RESOURCE_DISABLED: 10005, // 资源已停用，当前不可用
  OPERATION_NOT_ALLOWED: 10006, // 当前状态不允许操作，通常 HTTP 409
  UNSUPPORTED_OPERATION: 10007, // 系统不支持该操作类型
  DATA_VERSION_CONFLICT: 10008, // 乐观锁版本冲突，通常 HTTP 409
  IDEMPOTENCY_CONFLICT: 10009, // 幂等键冲突或重复提交，通常 HTTP 409
  QUOTA_EXCEEDED: 10010, // 配额或额度不足，通常 HTTP 429
  RATE_LIMITED: 10011, // 请求频率过高，通常 HTTP 429
  OPERATION_FAILED: 10012, // 无法归入更具体码的通用操作失败

  // 11xxx：认证与权限
  AUTH_INVALID_CREDENTIALS: 11000, // 用户名、手机号或密码错误
  AUTH_TOKEN_INVALID: 11001, // Token 缺失、无效或签名错误
  AUTH_TOKEN_EXPIRED: 11002, // Access Token 已过期
  AUTH_SESSION_REVOKED: 11003, // 登录会话已注销
  ACCOUNT_DISABLED: 11004, // 账号被禁用
  ACCOUNT_LOCKED: 11005, // 账号被安全锁定
  FORBIDDEN: 11006, // 已登录但没有权限
  UNAUTHORIZED: 11007, // 需要登录但未提供有效身份

  // 12xxx：LLM 与聊天领域
  LLM_CONFIG_INVALID: 12000, // 当前会话没有可用的模型配置
  LLM_UPSTREAM_ERROR: 12001, // 模型厂商调用失败
  LLM_UPSTREAM_TIMEOUT: 12002, // 模型厂商响应超时
  LLM_UPSTREAM_RATE_LIMITED: 12003, // 模型厂商限流
  CONTEXT_TOO_LONG: 12004, // 当前消息或上下文超过模型限制
  GENERATION_INTERRUPTED: 12005, // 服务异常导致生成中断
  GENERATION_IN_PROGRESS: 12006, // 同一会话已有生成任务

  // 13xxx：服务间调用
  UPSTREAM_SERVICE_ERROR: 13000, // 下游服务失败或非 2xx
  UPSTREAM_SERVICE_TIMEOUT: 13001, // 下游服务调用超时
  UPSTREAM_SERVICE_INVALID_RESPONSE: 13002, // 下游响应不符合统一契约

  // 19xxx：系统与协议
  INTERNAL_ERROR: 19000, // 未处理的内部异常，通常 HTTP 500
  SERVICE_UNAVAILABLE: 19001, // 服务维护或暂时不可用
  NOT_IMPLEMENTED: 19002, // 功能尚未实现，通常 HTTP 501
  METHOD_NOT_ALLOWED: 19003, // HTTP 方法不被允许，通常 HTTP 405
  HTTP_ERROR: 19004, // 未归类的框架 HTTP 异常

  // 前端本地错误码
  NETWORK_ERROR: -1,
  INVALID_RESPONSE: -2,
  REQUEST_FAILED: -3,
  EMPTY_STREAM: -4,
} as const

/** 这些业务码表示登录会话已经失效，需要清理前端登录态并重新登录。 */
const AUTH_SESSION_ERROR_CODES = new Set<number>([
  ErrorCode.AUTH_TOKEN_INVALID,
  ErrorCode.AUTH_TOKEN_EXPIRED,
  ErrorCode.AUTH_SESSION_REVOKED,
  ErrorCode.ACCOUNT_DISABLED,
  ErrorCode.UNAUTHORIZED,
])

export function isAuthSessionErrorCode(code: number): boolean {
  return AUTH_SESSION_ERROR_CODES.has(code)
}
