/**
 * E2E 测试环境变量。
 *
 * DATABASE_URL 必须存在才能通过启动配置校验，但正常 E2E 会 mock Drizzle 实例，
 * 不会真正连接该地址，因此测试不依赖开发者本机 PostgreSQL 状态。
 */
process.env.NODE_ENV = 'test';
process.env.PORT = process.env.PORT ?? '3000';
process.env.API_PREFIX = process.env.API_PREFIX ?? 'api/v1';
process.env.APP_NAME = process.env.APP_NAME ?? 'Sprig AI Node API';
process.env.APP_VERSION = process.env.APP_VERSION ?? '0.1.0';
process.env.DOCS_ENABLED = process.env.DOCS_ENABLED ?? 'false';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://test:test@127.0.0.1:5432/sprig_ai_test';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'silent';
process.env.CORS_ORIGINS = process.env.CORS_ORIGINS ?? 'http://localhost:5173';
process.env.JWT_SECRET_KEY =
  process.env.JWT_SECRET_KEY ??
  'test-only-jwt-secret-key-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? '1d';
