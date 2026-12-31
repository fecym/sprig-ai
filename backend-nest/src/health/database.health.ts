import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { HealthIndicatorService } from '@nestjs/terminus';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { schema } from '../database/schema';

/**
 * PostgreSQL 就绪检查。
 *
 * 只执行最轻量的 SELECT 1，不访问任何业务表，因此基础架构阶段也可以使用。
 * 超时设置为 2 秒，避免数据库网络异常时健康检查长时间挂起。
 */
@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  /** 返回 Terminus 可识别的 database 健康状态。 */
  isHealthy() {
    return this.healthIndicatorService
      .check('database')
      .attempt(async () => {
        await this.db.execute(sql`SELECT 1`);
      })
      .withTimeout('2s');
  }
}
