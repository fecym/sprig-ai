import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import type { AppConfig } from './config/env';
import { setupSwagger } from './openapi/swagger';

/**
 * 创建并启动 NestJS 应用。
 *
 * 基础设施相关动作集中放在启动入口，业务模块只声明自己的 Controller、
 * Service 和依赖，不关心全局前缀、CORS、日志适配器或文档开关。
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    // 先缓存启动期间日志，等 Pino Logger 就绪后再统一接管，避免启动日志格式不一致。
    bufferLogs: true,
  });

  const configService = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const logger = app.get(Logger);

  // 让 Nest 框架日志与业务日志都走同一套 Pino 配置。
  app.useLogger(logger);

  const apiPrefix = configService.getOrThrow('API_PREFIX');
  app.setGlobalPrefix(apiPrefix);

  const corsOrigins = configService.getOrThrow('CORS_ORIGINS');
  const allowAllOrigins = corsOrigins.includes('*');

  app.enableCors({
    // CORS_ORIGINS=* 时反射请求来源；浏览器规范下 credentials 不能与 * 同时使用。
    origin: allowAllOrigins ? true : corsOrigins,
    credentials: !allowAllOrigins,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-ID',
      'X-Service-Token',
    ],
    exposedHeaders: ['X-Request-ID'],
  });

  // 让 Drizzle / pg 连接池在进程退出时随应用一起关闭。
  app.enableShutdownHooks();

  // DOCS_ENABLED 为 false 时不注册 Swagger 路由，生产环境默认关闭。
  setupSwagger(app, configService);

  const port = configService.getOrThrow('PORT');
  await app.listen(port);
}

// 启动失败必须明确退出；此时 Pino 可能尚未初始化，因此使用控制台输出最可靠。
void bootstrap().catch((error: unknown) => {
  console.error('NestJS 应用启动失败:', error);
  process.exit(1);
});
