/**
 * 项目统一业务状态码。
 *
 * 约定：
 * - code = 0 表示成功；
 * - 10xxx：通用业务状态码，优先复用；
 * - 11xxx：认证与权限；
 * - 12xxx：LLM 与聊天领域；
 * - 13xxx：服务间调用；
 * - 19xxx：系统与 HTTP 协议；
 * - 20xxx 以上：后续正式业务模块按模块分配。
 *
 * 业务代码只使用这些业务码，不直接决定 HTTP 状态码。
 * 具体 HTTP 映射统一维护在 common/errors/http-status.ts。
 */
export const ErrorCode = {
  /** 请求成功。 */
  SUCCESS: 0,

  // 10xxx：通用业务状态码
  /** 参数或业务字段校验失败。 */
  VALIDATION_ERROR: 10000,
  /** 数据不存在。 */
  RESOURCE_NOT_FOUND: 10001,
  /** 创建时发现唯一数据已存在。 */
  RESOURCE_ALREADY_EXISTS: 10002,
  /** 数据仍被引用，不能删除。 */
  RESOURCE_IN_USE: 10003,
  /** 一般性资源冲突。 */
  RESOURCE_CONFLICT: 10004,
  /** 资源已停用，当前不可用。 */
  RESOURCE_DISABLED: 10005,
  /** 当前状态不允许执行该操作。 */
  OPERATION_NOT_ALLOWED: 10006,
  /** 系统不支持该操作类型。 */
  UNSUPPORTED_OPERATION: 10007,
  /** 乐观锁版本冲突。 */
  DATA_VERSION_CONFLICT: 10008,
  /** 幂等键冲突或重复提交。 */
  IDEMPOTENCY_CONFLICT: 10009,
  /** 配额或额度不足。 */
  QUOTA_EXCEEDED: 10010,
  /** 请求频率过高。 */
  RATE_LIMITED: 10011,
  /** 无法归入更具体码的通用操作失败。 */
  OPERATION_FAILED: 10012,
  /** 无效的参数。 */
  INVALID_PARAM: 10013,

  // 11xxx：认证与权限
  /** 用户名、手机号或密码错误。 */
  AUTH_INVALID_CREDENTIALS: 11000,
  /** Token 缺失、无效或签名错误。 */
  AUTH_TOKEN_INVALID: 11001,
  /** Access Token 已过期。 */
  AUTH_TOKEN_EXPIRED: 11002,
  /** 登录会话已注销。 */
  AUTH_SESSION_REVOKED: 11003,
  /** 账号被禁用。 */
  ACCOUNT_DISABLED: 11004,
  /** 账号因安全原因被锁定。 */
  ACCOUNT_LOCKED: 11005,
  /** 已登录但没有权限。 */
  FORBIDDEN: 11006,
  /** 需要登录但未提供有效身份。 */
  UNAUTHORIZED: 11007,

  // 12xxx：LLM 与聊天领域专属状态码
  /** 当前会话没有可用的 LLM 配置。 */
  LLM_CONFIG_INVALID: 12000,
  /** 模型厂商调用失败。 */
  LLM_UPSTREAM_ERROR: 12001,
  /** 模型厂商响应超时。 */
  LLM_UPSTREAM_TIMEOUT: 12002,
  /** 模型厂商限流。 */
  LLM_UPSTREAM_RATE_LIMITED: 12003,
  /** 当前消息或上下文超过模型限制。 */
  CONTEXT_TOO_LONG: 12004,
  /** 服务异常导致生成中断。 */
  GENERATION_INTERRUPTED: 12005,
  /** 同一会话已有生成任务。 */
  GENERATION_IN_PROGRESS: 12006,

  // 13xxx：服务间调用
  /** 下游服务失败或返回非 2xx。 */
  UPSTREAM_SERVICE_ERROR: 13000,
  /** 下游服务调用超时。 */
  UPSTREAM_SERVICE_TIMEOUT: 13001,
  /** 下游响应不符合统一契约。 */
  UPSTREAM_SERVICE_INVALID_RESPONSE: 13002,

  // 19xxx：系统与 HTTP 协议
  /** 未处理的内部异常。 */
  INTERNAL_ERROR: 19000,
  /** 服务维护或暂时不可用。 */
  SERVICE_UNAVAILABLE: 19001,
  /** 功能尚未实现。 */
  NOT_IMPLEMENTED: 19002,
  /** HTTP 方法不被允许。 */
  METHOD_NOT_ALLOWED: 19003,
  /** 未归类的框架 HTTP 异常。 */
  HTTP_ERROR: 19004,
} as const;

/** 由 ErrorCode 对象推导出的数值联合类型。 */
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
