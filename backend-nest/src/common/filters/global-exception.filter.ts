import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '../../config/env';
import { AppError } from '../errors/app-error';
import { ErrorCode } from '../errors/error-code';
import {
  getHttpErrorDescriptor,
  getHttpStatusForBusinessCode,
} from '../errors/http-status';
import type { ApiResponse } from '../http/api-response';

/** 统一异常过滤器解析后的响应数据。 */
interface ResolvedExceptionResponse {
  statusCode: number;
  code: number;
  message: string;
  data: unknown;
}

/**
 * 全局异常过滤器。
 *
 * 三类异常在这里收敛成同一种格式：
 * 1. Service 主动抛出的 AppError：业务码决定 HTTP 状态；
 * 2. Nest 框架抛出的 HttpException：按 HTTP 状态映射为统一业务码；
 * 3. 未处理异常：记录完整堆栈，返回 INTERNAL_ERROR，生产环境隐藏详情。
 *
 * 业务 Controller / Service 中不需要再写 try/catch 拼错误响应。
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  /** 只有本地开发环境向前端返回堆栈等调试数据。 */
  private readonly exposeDebugErrors: boolean;

  constructor(
    configService: ConfigService<AppConfig, true>,
    private readonly logger: PinoLogger,
  ) {
    this.exposeDebugErrors =
      configService.getOrThrow('NODE_ENV') === 'development';
    this.logger.setContext(GlobalExceptionFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: unknown }>();
    const response = http.getResponse<Response>();

    const resolved = this.resolveException(exception);
    const requestId =
      typeof request.id === 'string' || typeof request.id === 'number'
        ? String(request.id)
        : undefined;

    // Pino 中间件通常会写入响应头；这里兜底，保证异常响应也带请求 ID。
    if (requestId && !response.getHeader('X-Request-ID')) {
      response.setHeader('X-Request-ID', requestId);
    }

    this.logException(exception, request, resolved, requestId);

    const body: ApiResponse = {
      code: resolved.code,
      message: resolved.message,
      data: resolved.data,
    };

    response.status(resolved.statusCode).json(body);
  }

  /** 把不同来源的异常转换成统一的业务码、消息、HTTP 状态和 data。 */
  private resolveException(exception: unknown): ResolvedExceptionResponse {
    if (exception instanceof AppError) {
      return {
        statusCode: getHttpStatusForBusinessCode(exception.code),
        code: exception.code,
        message: exception.message,
        data: exception.data,
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const descriptor = getHttpErrorDescriptor(statusCode);
      const debugData =
        this.exposeDebugErrors && statusCode >= 500
          ? this.buildDebugData(exception)
          : null;

      return {
        statusCode,
        code: descriptor.code,
        message: descriptor.message,
        data: debugData,
      };
    }

    return {
      statusCode: 500,
      code: ErrorCode.INTERNAL_ERROR,
      message: '服务器内部错误',
      data: this.exposeDebugErrors ? this.buildDebugData(exception) : null,
    };
  }

  /** 构造本地开发环境的异常调试信息；生产环境永远不会调用。 */
  private buildDebugData(exception: unknown): Record<string, unknown> {
    if (exception instanceof Error) {
      return {
        exceptionType: exception.name,
        exceptionMessage: exception.message,
        stack: exception.stack ?? null,
      };
    }

    return {
      exceptionType: typeof exception,
      exceptionMessage: String(exception),
      stack: null,
    };
  }

  /** 5xx 记录完整错误，4xx 业务拒绝记录精简警告，避免日志噪音和密钥泄漏。 */
  private logException(
    exception: unknown,
    request: Request,
    resolved: ResolvedExceptionResponse,
    requestId: string | undefined,
  ): void {
    const context = {
      requestId,
      statusCode: resolved.statusCode,
      errorCode: resolved.code,
      method: request.method,
      path: request.originalUrl,
    };

    if (resolved.statusCode >= 500) {
      this.logger.error(
        {
          ...context,
          err:
            exception instanceof Error
              ? exception
              : new Error(String(exception)),
        },
        '请求处理失败',
      );
      return;
    }

    this.logger.warn(context, '请求被业务规则或 HTTP 协议拒绝');
  }
}
