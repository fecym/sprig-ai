import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { AppConfig } from '../config/env';
import { schema } from './schema';

/**
 * 数据库基础模块。
 *
 * 使用 @nestjs/drizzle 管理 node-postgres 连接池：
 * - 连接串来自已校验的 DATABASE_URL；
 * - casing=snake_case 让 TypeScript 字段保持 camelCase，数据库列使用 snake_case；
 * - 应用关闭时由 DrizzleModule 自动关闭连接池；
 * - 标记为 @Global 后，后续业务模块直接注入 @InjectDrizzle() 即可。
 *
 * 这里不包含任何表结构、查询或 Repository 抽象，避免在基础阶段引入业务耦合。
 */
@Global()
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => ({
        drizzle,
        connection: configService.getOrThrow('DATABASE_URL'),
        schema,
        casing: 'snake_case' as const,
      }),
    }),
  ],
  exports: [DrizzleModule],
})
export class DatabaseModule {}
