import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { createStandardSchemaValidationPipe } from './common/validation/create-validation-pipe';
import { validateEnvironment, type AppConfig } from './config/env';
import { createLoggerParams } from './config/logger.config';
import { DatabaseModule } from './database/database.module';
import { DemoNotesModule } from './demo-notes/demo-notes.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';

/**
 * 应用根模块。
 *
 * 这里只组装与具体业务无关的基础能力：
 * - 环境变量读取与启动时校验；
 * - Pino 结构化日志与请求 ID；
 * - PostgreSQL / Drizzle 数据库连接；
 * - 健康检查；
 * - 全局参数校验、统一响应包装和统一异常处理。
 *
 * 后续用户、LLM、会话、消息等业务模块各自创建 Module，再按需导入根模块即可。
 * 不要把业务查询、业务规则或第三方模型调用直接写进这里。
 */
@Module({
  imports: [
    // ConfigModule.forRoot 在 Nest 12 中会异步加载并校验 .env 与 process.env。
    // validateEnvironment 失败时应用直接终止启动，避免带着错误配置运行。
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnvironment,
    }),
    // 全局 Pino 日志。开发环境使用 pino-pretty，生产环境保持单行 JSON。
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) =>
        createLoggerParams(configService),
    }),
    // 数据库模块只负责建立连接池和暴露 Drizzle 实例，不包含任何业务表。
    DatabaseModule,
    // 教学演示模块：展示 Model -> Schema -> Service -> Controller 的完整链路。
    DemoNotesModule,
    // 提供进程存活检查与数据库就绪检查。
    HealthModule,
    // UsersModule 先导入并导出 UserService，AuthModule 单向依赖它。
    UsersModule,
    AuthModule,
  ],
  providers: [
    // 通过 APP_PIPE 注册后，测试环境和正式启动都会自动拥有 Standard Schema 校验能力。
    {
      provide: APP_PIPE,
      useFactory: createStandardSchemaValidationPipe,
    },
    // 所有普通 JSON 响应统一包装为 { code, message, data }。
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
    // 所有异常统一映射为 { code, message, data }，业务层不处理 HTTP 状态码。
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
