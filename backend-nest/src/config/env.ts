import { z } from 'zod';

/**
 * 支持的应用运行环境。
 *
 * development：本地开发，返回完整调试异常，日志使用可读格式；
 * test：自动化测试，行为接近开发环境但不输出彩色日志；
 * production：生产环境，隐藏异常堆栈，日志输出结构化 JSON。
 */
const nodeEnvSchema = z
  .enum(['development', 'test', 'production'])
  .default('development');

const logLevelSchema = z
  .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
  .optional();

/**
 * 把环境变量中的布尔文本转换成真正的 boolean。
 *
 * 环境变量本质上都是字符串，不能直接把 "false" 当作真值使用。
 * 未配置时返回 undefined，由最终 transform 根据环境决定默认值。
 */
const optionalBooleanFromEnv = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value, context) => {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value === 'boolean') {
      return value;
    }

    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }

    context.addIssue({
      code: 'custom',
      message: '必须是 true、false、1 或 0',
    });
    return z.NEVER;
  });

/**
 * 统一 API 前缀格式，避免 .env 写成 /api/v1/ 时出现双斜杠。
 */
function normalizeApiPrefix(value: string): string {
  return value.trim().replace(/^\/+|\/+$/g, '');
}

/**
 * 判断 DATABASE_URL 是否是 node-postgres 支持的连接串。
 *
 * 这里只接受 postgresql:// 与 postgres://，不会误接收 Python 专用的
 * postgresql+asyncpg:// 驱动前缀。
 */
function isPostgresConnectionUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'postgresql:' || url.protocol === 'postgres:') &&
      url.hostname.length > 0 &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}

/**
 * 原始环境变量 Schema。
 *
 * 所有配置在应用启动时一次性校验，配置缺失或格式错误时直接中止启动，
 * 避免请求运行到一半才因为错误配置失败。
 */
const rawEnvironmentSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_PREFIX: z
    .string()
    .default('api/v1')
    .transform(normalizeApiPrefix)
    .refine((value) => value.length > 0, 'API_PREFIX 不能为空'),
  APP_NAME: z.string().trim().min(1).default('Sprig AI Node API'),
  APP_VERSION: z.string().trim().min(1).default('0.1.0'),
  DOCS_ENABLED: optionalBooleanFromEnv,
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, 'DATABASE_URL 不能为空')
    .refine(
      isPostgresConnectionUrl,
      '必须是 postgresql:// 或 postgres:// 开头的 PostgreSQL 连接串',
    ),
  LOG_LEVEL: logLevelSchema,
  // 是否同时写入本地文件；容器化部署默认关闭，交给 stdout 采集。
  LOG_TO_FILE: optionalBooleanFromEnv,
  LOG_FILE_PATH: z
    .string()
    .trim()
    .min(1, 'LOG_FILE_PATH 不能为空')
    .default('logs/app.log'),
  LOG_FILE_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024, 'LOG_FILE_MAX_BYTES 不能小于 1024')
    .default(10 * 1024 * 1024),
  LOG_FILE_BACKUP_COUNT: z.coerce
    .number()
    .int()
    .min(1, 'LOG_FILE_BACKUP_COUNT 不能小于 1')
    .max(100, 'LOG_FILE_BACKUP_COUNT 不能超过 100')
    .default(5),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .refine((origins) => origins.length > 0, 'CORS_ORIGINS 至少配置一个来源'),
  // JWT 签名密钥使用独立配置，生产环境至少 32 个字符并由密钥管理服务注入。
  JWT_SECRET_KEY: z.string().min(32, 'JWT_SECRET_KEY 至少需要 32 个字符'),
  // 支持 86400、30m、12h、1d 这类过期时间写法。
  JWT_EXPIRES_IN: z
    .string()
    .trim()
    .regex(
      /^(?:[1-9]\d*)(?:[smhd])?$/,
      'JWT_EXPIRES_IN 格式应为 1d、12h、30m 或秒数',
    )
    .default('1d'),
});

/**
 * 最终应用配置 Schema。
 *
 * LOG_LEVEL 与 DOCS_ENABLED 在此补默认值：
 * - 开发环境默认 debug 日志并开启文档；
 * - 生产环境默认 info 日志并关闭文档，避免泄露接口结构。
 */
export const environmentSchema = rawEnvironmentSchema.transform(
  (environment) => ({
    ...environment,
    LOG_LEVEL:
      environment.LOG_LEVEL ??
      (environment.NODE_ENV === 'development' ? 'debug' : 'info'),
    DOCS_ENABLED:
      environment.DOCS_ENABLED ?? environment.NODE_ENV !== 'production',
    LOG_TO_FILE: environment.LOG_TO_FILE ?? false,
  }),
);

export type NodeEnvironment = z.infer<typeof nodeEnvSchema>;
export type LogLevel = z.infer<typeof environmentSchema>['LOG_LEVEL'];
export type AppConfig = z.infer<typeof environmentSchema>;

/**
 * 供 ConfigModule.forRoot({ validate }) 使用的校验函数。
 *
 * 错误信息只输出字段名和原因，不拼接 DATABASE_URL 等原始值，防止密码进入日志。
 */
export function validateEnvironment(
  environment: Record<string, unknown>,
): AppConfig {
  const result = environmentSchema.safeParse(environment);

  if (!result.success) {
    const details = result.error.issues.map((issue) => {
      const field = issue.path.length > 0 ? issue.path.join('.') : 'ENV';
      return `${field}: ${issue.message}`;
    });

    throw new Error(`环境变量配置校验失败:\n${details.join('\n')}`);
  }

  return result.data;
}
