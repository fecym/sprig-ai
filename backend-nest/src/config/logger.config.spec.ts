import { describe, expect, it, jest } from '@jest/globals';
import type { ConfigService } from '@nestjs/config';
import { resolve } from 'node:path';
import type { AppConfig } from './env';
import { createLoggerParams } from './logger.config';

/** 构造 logger.config 所需的配置服务替身。 */
function createConfigService(overrides: Partial<AppConfig> = {}) {
  const values: AppConfig = {
    NODE_ENV: 'production',
    PORT: 3000,
    API_PREFIX: 'api/v1',
    APP_NAME: 'Test API',
    APP_VERSION: '0.1.0',
    DOCS_ENABLED: false,
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    LOG_LEVEL: 'info',
    LOG_TO_FILE: false,
    LOG_FILE_PATH: 'logs/app.log',
    LOG_FILE_MAX_BYTES: 10 * 1024 * 1024,
    LOG_FILE_BACKUP_COUNT: 5,
    CORS_ORIGINS: ['http://localhost:5173'],
    JWT_SECRET_KEY: 'test-only-jwt-secret-key-with-at-least-32-characters',
    JWT_EXPIRES_IN: '1d',
    ...overrides,
  };

  return {
    getOrThrow: jest.fn((key: keyof AppConfig) => values[key]),
  } as unknown as ConfigService<AppConfig, true>;
}

function getTransport(configService: ConfigService<AppConfig, true>) {
  const params = createLoggerParams(configService);
  return (params.pinoHttp as { transport?: unknown }).transport;
}

describe('createLoggerParams 文件日志配置', () => {
  it('生产环境默认只输出 stdout JSON，不启用 transport', () => {
    expect(getTransport(createConfigService())).toBeUndefined();
  });

  it('开发环境默认使用 pino-pretty 输出控制台', () => {
    expect(
      getTransport(createConfigService({ NODE_ENV: 'development' })),
    ).toEqual({
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname',
      },
    });
  });

  it('生产环境开启文件日志时同时输出 stdout 和 pino-roll 文件', () => {
    expect(
      getTransport(
        createConfigService({
          NODE_ENV: 'production',
          LOG_TO_FILE: true,
          LOG_FILE_PATH: 'logs/app.log',
          LOG_FILE_MAX_BYTES: 10 * 1024 * 1024,
          LOG_FILE_BACKUP_COUNT: 5,
        }),
      ),
    ).toEqual({
      targets: [
        {
          target: 'pino/file',
          options: { destination: 1 },
        },
        {
          target: 'pino-roll',
          options: {
            file: resolve(process.cwd(), 'logs/app.log'),
            size: 10,
            limit: { count: 5 },
            mkdir: true,
          },
        },
      ],
    });
  });

  it('开发环境开启文件日志时控制台保留 pretty，文件使用 JSON 轮转', () => {
    const transport = getTransport(
      createConfigService({
        NODE_ENV: 'development',
        LOG_TO_FILE: true,
      }),
    ) as { targets: Array<{ target: string }> };

    expect(transport.targets[0]?.target).toBe('pino-pretty');
    expect(transport.targets[1]?.target).toBe('pino-roll');
  });
});
