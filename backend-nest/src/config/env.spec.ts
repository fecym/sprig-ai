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

describe('环境变量校验', () => {
  it('缺少 DATABASE_URL 时中止启动并明确指出字段', () => {
    expect(() => validateEnvironment({ NODE_ENV: 'development' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('校验失败时不把数据库密码等原始配置写入错误消息', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://user:super-secret-password@localhost:3306/app',
      }),
    ).toThrow(/DATABASE_URL/);

    try {
      validateEnvironment({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://user:super-secret-password@localhost:3306/app',
      });
    } catch (error) {
      expect(String(error)).not.toContain('super-secret-password');
    }
  });

  it('开发环境补齐日志、文档默认值并规范化 API 前缀与 CORS', () => {
    const config = validateEnvironment({
      ...createBaseEnvironment(),
      API_PREFIX: '/api/v1/',
      CORS_ORIGINS: 'http://localhost:5173, http://127.0.0.1:5173',
    });

    expect(config.API_PREFIX).toBe('api/v1');
    expect(config.CORS_ORIGINS).toEqual([
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]);
    expect(config.LOG_LEVEL).toBe('debug');
    expect(config.DOCS_ENABLED).toBe(true);
    expect(config.LOG_TO_FILE).toBe(false);
    expect(config.LOG_FILE_PATH).toBe('logs/app.log');
    expect(config.LOG_FILE_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(config.LOG_FILE_BACKUP_COUNT).toBe(5);
    expect(config.PORT).toBe(3000);
  });

  it('生产环境默认关闭文档并使用 info 日志', () => {
    const config = validateEnvironment({
      ...createBaseEnvironment(),
      NODE_ENV: 'production',
    });

    expect(config.DOCS_ENABLED).toBe(false);
    expect(config.LOG_LEVEL).toBe('info');
  });

  it('布尔配置只接受明确的 true/false/1/0', () => {
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        DOCS_ENABLED: 'maybe',
      }),
    ).toThrow(/DOCS_ENABLED/);
  });

  it('JWT 密钥太短时拒绝启动', () => {
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        JWT_SECRET_KEY: 'too-short',
      }),
    ).toThrow(/JWT_SECRET_KEY/);
  });

  it('JWT 过期时间只接受秒数或 s/m/h/d 单位', () => {
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        JWT_EXPIRES_IN: 'forever',
      }),
    ).toThrow(/JWT_EXPIRES_IN/);
  });

  it('文件日志配置支持布尔和数字字符串', () => {
    const config = validateEnvironment({
      ...createBaseEnvironment(),
      LOG_TO_FILE: 'true',
      LOG_FILE_PATH: 'logs/custom.log',
      LOG_FILE_MAX_BYTES: '2048',
      LOG_FILE_BACKUP_COUNT: '3',
    });

    expect(config.LOG_TO_FILE).toBe(true);
    expect(config.LOG_FILE_PATH).toBe('logs/custom.log');
    expect(config.LOG_FILE_MAX_BYTES).toBe(2048);
    expect(config.LOG_FILE_BACKUP_COUNT).toBe(3);
  });

  it('文件日志轮转参数不合法时拒绝启动', () => {
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        LOG_FILE_MAX_BYTES: '100',
      }),
    ).toThrow(/LOG_FILE_MAX_BYTES/);
    expect(() =>
      validateEnvironment({
        ...createBaseEnvironment(),
        LOG_FILE_BACKUP_COUNT: '0',
      }),
    ).toThrow(/LOG_FILE_BACKUP_COUNT/);
  });
});
