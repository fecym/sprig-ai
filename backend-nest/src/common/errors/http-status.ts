import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-code';

/** 框架 HTTP 状态映射后的业务错误描述。 */
export interface HttpErrorDescriptor {
  /** 返回给前端的业务码。 */
  code: ErrorCode;
  /** 不依赖框架内部文案的标准错误消息。 */
  message: string;
}

/**
 * 业务码 -> HTTP 状态码。
 *
 * 这张表是业务码与 HTTP 协议层之间唯一的映射位置。Service 只抛 AppError，
 * Controller 不手写 @HttpCode，从而避免同一业务错误在不同接口返回不同状态。
 */
export const BUSINESS_CODE_TO_HTTP_STATUS: ReadonlyMap<number, number> =
  new Map<number, number>([
    [ErrorCode.SUCCESS, HttpStatus.OK],
    [ErrorCode.VALIDATION_ERROR, HttpStatus.UNPROCESSABLE_ENTITY],
    [ErrorCode.RESOURCE_NOT_FOUND, HttpStatus.NOT_FOUND],
    [ErrorCode.RESOURCE_ALREADY_EXISTS, HttpStatus.CONFLICT],
    [ErrorCode.RESOURCE_IN_USE, HttpStatus.CONFLICT],
    [ErrorCode.RESOURCE_CONFLICT, HttpStatus.CONFLICT],
    [ErrorCode.RESOURCE_DISABLED, HttpStatus.CONFLICT],
    [ErrorCode.OPERATION_NOT_ALLOWED, HttpStatus.CONFLICT],
    [ErrorCode.UNSUPPORTED_OPERATION, HttpStatus.BAD_REQUEST],
    [ErrorCode.DATA_VERSION_CONFLICT, HttpStatus.CONFLICT],
    [ErrorCode.IDEMPOTENCY_CONFLICT, HttpStatus.CONFLICT],
    [ErrorCode.QUOTA_EXCEEDED, HttpStatus.TOO_MANY_REQUESTS],
    [ErrorCode.RATE_LIMITED, HttpStatus.TOO_MANY_REQUESTS],
    [ErrorCode.OPERATION_FAILED, HttpStatus.BAD_REQUEST],
    [ErrorCode.INVALID_PARAM, HttpStatus.BAD_REQUEST],
    [ErrorCode.AUTH_INVALID_CREDENTIALS, HttpStatus.UNAUTHORIZED],
    [ErrorCode.AUTH_TOKEN_INVALID, HttpStatus.UNAUTHORIZED],
    [ErrorCode.AUTH_TOKEN_EXPIRED, HttpStatus.UNAUTHORIZED],
    [ErrorCode.AUTH_SESSION_REVOKED, HttpStatus.UNAUTHORIZED],
    [ErrorCode.ACCOUNT_DISABLED, HttpStatus.FORBIDDEN],
    [ErrorCode.ACCOUNT_LOCKED, HttpStatus.LOCKED],
    [ErrorCode.FORBIDDEN, HttpStatus.FORBIDDEN],
    [ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED],
    [ErrorCode.LLM_CONFIG_INVALID, HttpStatus.UNPROCESSABLE_ENTITY],
    [ErrorCode.LLM_UPSTREAM_ERROR, HttpStatus.BAD_GATEWAY],
    [ErrorCode.LLM_UPSTREAM_TIMEOUT, HttpStatus.GATEWAY_TIMEOUT],
    [ErrorCode.LLM_UPSTREAM_RATE_LIMITED, HttpStatus.TOO_MANY_REQUESTS],
    [ErrorCode.CONTEXT_TOO_LONG, HttpStatus.UNPROCESSABLE_ENTITY],
    [ErrorCode.GENERATION_INTERRUPTED, HttpStatus.INTERNAL_SERVER_ERROR],
    [ErrorCode.GENERATION_IN_PROGRESS, HttpStatus.CONFLICT],
    [ErrorCode.UPSTREAM_SERVICE_ERROR, HttpStatus.BAD_GATEWAY],
    [ErrorCode.UPSTREAM_SERVICE_TIMEOUT, HttpStatus.GATEWAY_TIMEOUT],
    [ErrorCode.UPSTREAM_SERVICE_INVALID_RESPONSE, HttpStatus.BAD_GATEWAY],
    [ErrorCode.INTERNAL_ERROR, HttpStatus.INTERNAL_SERVER_ERROR],
    [ErrorCode.SERVICE_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE],
    [ErrorCode.NOT_IMPLEMENTED, HttpStatus.NOT_IMPLEMENTED],
    [ErrorCode.METHOD_NOT_ALLOWED, HttpStatus.METHOD_NOT_ALLOWED],
    [ErrorCode.HTTP_ERROR, HttpStatus.BAD_REQUEST],
  ]);

/**
 * Nest / Express 框架自身抛出的 HTTP 异常 -> 统一业务错误。
 *
 * 已知状态使用固定文案，避免把框架英文消息直接暴露给前端；
 * 未登记状态统一降级为 HTTP_ERROR。
 */
export const HTTP_STATUS_TO_BUSINESS_ERROR: ReadonlyMap<
  number,
  HttpErrorDescriptor
> = new Map<number, HttpErrorDescriptor>([
  [
    HttpStatus.BAD_REQUEST,
    { code: ErrorCode.HTTP_ERROR, message: '请求处理失败' },
  ],
  [
    HttpStatus.UNAUTHORIZED,
    { code: ErrorCode.UNAUTHORIZED, message: '请先登录或重新登录' },
  ],
  [
    HttpStatus.FORBIDDEN,
    { code: ErrorCode.FORBIDDEN, message: '没有权限执行该操作' },
  ],
  [
    HttpStatus.NOT_FOUND,
    { code: ErrorCode.RESOURCE_NOT_FOUND, message: '请求的资源不存在' },
  ],
  [
    HttpStatus.METHOD_NOT_ALLOWED,
    { code: ErrorCode.METHOD_NOT_ALLOWED, message: '请求方法不被允许' },
  ],
  [
    HttpStatus.CONFLICT,
    { code: ErrorCode.RESOURCE_CONFLICT, message: '请求资源发生冲突' },
  ],
  [
    HttpStatus.UNPROCESSABLE_ENTITY,
    { code: ErrorCode.VALIDATION_ERROR, message: '请求参数校验失败' },
  ],
  [
    HttpStatus.TOO_MANY_REQUESTS,
    { code: ErrorCode.RATE_LIMITED, message: '请求过于频繁，请稍后再试' },
  ],
  [
    HttpStatus.INTERNAL_SERVER_ERROR,
    { code: ErrorCode.INTERNAL_ERROR, message: '服务器内部错误' },
  ],
  [
    HttpStatus.NOT_IMPLEMENTED,
    { code: ErrorCode.NOT_IMPLEMENTED, message: '功能尚未实现' },
  ],
  [
    HttpStatus.SERVICE_UNAVAILABLE,
    { code: ErrorCode.SERVICE_UNAVAILABLE, message: '服务暂时不可用' },
  ],
]);

/** 根据业务码获取 HTTP 状态码；未登记的 AppError 默认按 400 返回。 */
export function getHttpStatusForBusinessCode(code: number): number {
  return BUSINESS_CODE_TO_HTTP_STATUS.get(code) ?? HttpStatus.BAD_REQUEST;
}

/** 根据框架 HTTP 状态获取统一业务错误描述；未知状态回退为 HTTP_ERROR。 */
export function getHttpErrorDescriptor(
  statusCode: number,
): HttpErrorDescriptor {
  return (
    HTTP_STATUS_TO_BUSINESS_ERROR.get(statusCode) ?? {
      code: ErrorCode.HTTP_ERROR,
      message: '请求处理失败',
    }
  );
}
