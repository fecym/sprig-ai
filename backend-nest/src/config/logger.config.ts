import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Params } from 'nestjs-pino';
import { stdTimeFunctions } from 'pino';
import type { AppConfig } from './env';

/**
 * 取出或生成请求 ID。
 *
 * 上游网关已经传入合法的 X-Request-ID 时继续沿用，便于跨服务串联日志；
 * 缺失或格式不合法时生成 UUID，避免把任意超长文本直接写进日志和响应头。
 */
function resolveRequestId(
  request: IncomingMessage,
  response: ServerResponse,
): string {
  const headerValue = request.headers['x-request-id'];
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const requestId =
    candidate && /^[A-Za-z0-9._:-]{1,128}$/.test(candidate)
      ? candidate
      : randomUUID();

  response.setHeader('X-Request-ID', requestId);
  return requestId;
}

/**
 * 构造 nestjs-pino 配置。
 *
 * 开发环境使用 pino-pretty 输出易读日志；生产环境不启用 transport，
 * 直接向 stdout 输出单行 JSON，交给日志采集平台处理。
 */
export function createLoggerParams(
  configService: ConfigService<AppConfig, true>,
): Params {
  const environment = configService.getOrThrow('NODE_ENV');
  const logLevel = configService.getOrThrow('LOG_LEVEL');
  const serviceName = configService.getOrThrow('APP_NAME');
  const serviceVersion = configService.getOrThrow('APP_VERSION');
  const logToFile = configService.getOrThrow('LOG_TO_FILE');
  const logFilePath = configService.getOrThrow('LOG_FILE_PATH');
  const logFileMaxBytes = configService.getOrThrow('LOG_FILE_MAX_BYTES');
  const logFileBackupCount = configService.getOrThrow('LOG_FILE_BACKUP_COUNT');
  const isDevelopment = environment === 'development';

  // 开发环境控制台使用彩色可读格式；生产环境控制台保持单行 JSON。
  const consoleTarget = isDevelopment
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      }
    : {
        // destination=1 表示写入 stdout。
        target: 'pino/file',
        options: {
          destination: 1,
        },
      };

  // pino-roll 的数字 size 单位是 MB；这里把环境变量的字节数转换后传入。
  const logFileTarget = logToFile
    ? {
        target: 'pino-roll',
        options: {
          file: resolve(process.cwd(), logFilePath),
          size: logFileMaxBytes / (1024 * 1024),
          limit: {
            count: logFileBackupCount,
          },
          mkdir: true,
        },
      }
    : null;

  // 不写文件时保持原行为；开启文件日志后同时保留控制台输出，文件始终为 JSON。
  const transport = logFileTarget
    ? {
        targets: [consoleTarget, logFileTarget],
      }
    : isDevelopment
      ? consoleTarget
      : undefined;

  return {
    pinoHttp: {
      level: logLevel,
      timestamp: stdTimeFunctions.isoTime,
      // base 会附加到应用内所有日志，而不仅是 HTTP 访问日志。
      base: {
        service: serviceName,
        version: serviceVersion,
        environment,
      },
      // Pino 使用 transport 时不允许顶层自定义 formatters.level，因此保留
      // Pino 标准数字级别；pino-pretty 会自动显示为 INFO/WARN/ERROR。
      genReqId: (request, response) => resolveRequestId(request, response),
      // 自动访问日志也把请求 ID 放在顶层，便于日志平台统一按 requestId 检索。
      customProps: (request) => ({ requestId: request.id }),
      customAttributeKeys: {
        // 与 Python 后端和日志查询字段保持统一，使用 requestId 而不是 reqId。
        reqId: 'requestId',
      },
      customLogLevel: (_request, response, error) => {
        if (error || response.statusCode >= 500) {
          return 'error';
        }
        if (response.statusCode >= 400) {
          return 'warn';
        }
        return 'info';
      },
      // 常见敏感认证信息在进入日志前统一脱敏。
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-api-key"]',
          'req.headers["x-service-token"]',
          'res.headers["set-cookie"]',
        ],
        censor: '[REDACTED]',
      },
      transport,
    },
  };
}
