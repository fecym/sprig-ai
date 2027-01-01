import { describe, expect, it } from '@jest/globals';
import { validateEnvironment } from './env';

/** 构造一组满足必填项的最小环境变量。 */
function createBaseEnvironment(): Record<string, unknown> {
  return {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://sprig:sprig@localhost:5432/sprig_ai',
    JWT_SECRET_KEY: 'test-only-jwt-secret-key-with-at-least-32-characters',
  };
}

describe('启动配置校验', () => {
  it('缺少必填配置或连接串格式错误时拒绝启动，且不泄露密码', () => {
    expect(() => validateEnvironment({ NODE_ENV: 'development' })).toThrow(
      /DATABASE_URL/,
    );

    try {
      validateEnvironment({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://user:super-secret-password@localhost:3306/app',
        JWT_SECRET_KEY: 'test-only-jwt-secret-key-with-at-least-32-characters',
      });
    } catch (error) {
      expect(String(error)).not.toContain('super-secret-password');
    }
  });

  it('补齐开发环境默认值并支持文件日志配置', () => {
    const config = validateEnvironment({
      ...createBaseEnvironment(),
      API_PREFIX: '/api/v1/',
      LOG_TO_FILE: 'true',
      LOG_FILE_MAX_BYTES: '2048',
      LOG_FILE_BACKUP_COUNT: '3',
    });

    expect(config.API_PREFIX).toBe('api/v1');
    expect(config.LOG_LEVEL).toBe('debug');
    expect(config.LOG_TO_FILE).toBe(true);
    expect(config.LOG_FILE_MAX_BYTES).toBe(2048);
    expect(config.LOG_FILE_BACKUP_COUNT).toBe(3);
    expect(config.DOCS_ENABLED).toBe(true);
  });

  it('JWT 和文件日志的关键安全配置非法时拒绝启动', () => {
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        JWT_SECRET_KEY: 'too-short',
      }),
    ).toThrow(/JWT_SECRET_KEY/);
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        JWT_EXPIRES_IN: 'forever',
      }),
    ).toThrow(/JWT_EXPIRES_IN/);
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        LOG_FILE_MAX_BYTES: '100',
      }),
    ).toThrow(/LOG_FILE_MAX_BYTES/);
  });
});
