import {
  ArgumentsHost,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';
import type { PinoLogger } from 'nestjs-pino';
import type { AppConfig, NodeEnvironment } from '../../config/env';
import { AppError } from '../errors/app-error';
import { ErrorCode } from '../errors/error-code';
import { GlobalExceptionFilter } from './global-exception.filter';

interface FilterTestContext {
  filter: GlobalExceptionFilter;
  response: {
    status: ReturnType<typeof jest.fn>;
    json: ReturnType<typeof jest.fn>;
    getHeader: ReturnType<typeof jest.fn>;
    setHeader: ReturnType<typeof jest.fn>;
  };
  logger: {
    setContext: ReturnType<typeof jest.fn>;
    error: ReturnType<typeof jest.fn>;
    warn: ReturnType<typeof jest.fn>;
  };
  host: ArgumentsHost;
}

/** 根据指定环境构造过滤器及可观察的 mock 上下文。 */
function createFilterTestContext(
  environment: NodeEnvironment = 'development',
): FilterTestContext {
  const configService = {
    getOrThrow: jest.fn((key: keyof AppConfig) =>
      key === 'NODE_ENV' ? environment : undefined,
    ),
  } as unknown as ConfigService<AppConfig, true>;

  const logger = {
    setContext: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  };

  const response = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
    getHeader: jest.fn().mockReturnValue(undefined),
    setHeader: jest.fn(),
  };

  const request = {
    id: 'filter-test-request-id',
    method: 'GET',
    originalUrl: '/api/v1/test',
  } as Request & { id?: string };

  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response as unknown as Response,
    }),
  } as unknown as ArgumentsHost;

  return {
    filter: new GlobalExceptionFilter(
      configService,
      logger as unknown as PinoLogger,
    ),
    response,
    logger,
    host,
  };
}

describe('GlobalExceptionFilter', () => {
  it('把 AppError 的业务码映射为 HTTP 状态且保留 data', () => {
    const context = createFilterTestContext();
    const error = new AppError({
      code: ErrorCode.RESOURCE_ALREADY_EXISTS,
      message: '同名记录已存在',
      data: { field: 'name' },
    });

    context.filter.catch(error, context.host);

    expect(context.response.status).toHaveBeenCalledWith(409);
    expect(context.response.json).toHaveBeenCalledWith({
      code: 10002,
      message: '同名记录已存在',
      data: { field: 'name' },
    });
    expect(context.response.setHeader).toHaveBeenCalledWith(
      'X-Request-ID',
      'filter-test-request-id',
    );
    expect(context.logger.warn).toHaveBeenCalledTimes(1);
  });

  it('框架 404 异常统一映射为 RESOURCE_NOT_FOUND', () => {
    const context = createFilterTestContext();

    context.filter.catch(
      new NotFoundException('Cannot GET /missing'),
      context.host,
    );

    expect(context.response.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(context.response.json).toHaveBeenCalledWith({
      code: ErrorCode.RESOURCE_NOT_FOUND,
      message: '请求的资源不存在',
      data: null,
    });
  });

  it('本地开发环境返回未知异常的完整调试信息', () => {
    const context = createFilterTestContext('development');
    const error = new Error('数据库连接意外断开');

    context.filter.catch(error, context.host);

    expect(context.response.status).toHaveBeenCalledWith(500);
    expect(context.response.json).toHaveBeenCalledWith({
      code: ErrorCode.INTERNAL_ERROR,
      message: '服务器内部错误',
      data: expect.objectContaining({
        exceptionType: 'Error',
        exceptionMessage: '数据库连接意外断开',
        stack: expect.stringContaining('Error: 数据库连接意外断开'),
      }),
    });
    expect(context.logger.error).toHaveBeenCalledTimes(1);
  });

  it('生产环境隐藏未知异常详情', () => {
    const context = createFilterTestContext('production');

    context.filter.catch(new Error('内部敏感信息'), context.host);

    expect(context.response.json).toHaveBeenCalledWith({
      code: ErrorCode.INTERNAL_ERROR,
      message: '服务器内部错误',
      data: null,
    });
  });

  it('5xx HttpException 也统一为内部错误业务码', () => {
    const context = createFilterTestContext('test');

    context.filter.catch(
      new HttpException('upstream failed', HttpStatus.INTERNAL_SERVER_ERROR),
      context.host,
    );

    expect(context.response.json).toHaveBeenCalledWith({
      code: ErrorCode.INTERNAL_ERROR,
      message: '服务器内部错误',
      data: null,
    });
  });
});
