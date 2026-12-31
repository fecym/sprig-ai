import { describe, expect, it, jest } from '@jest/globals';
import { HealthIndicatorService } from '@nestjs/terminus';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { schema } from '../database/schema';
import { DatabaseHealthIndicator } from './database.health';

type DatabaseHealthResult = {
  database: {
    status: 'up' | 'down';
    message?: string;
  };
};

describe('DatabaseHealthIndicator', () => {
  it('SELECT 1 成功时返回 up', async () => {
    const execute = jest
      .fn<() => Promise<unknown>>()
      .mockResolvedValue([{ '?column?': 1 }]);
    const indicator = new DatabaseHealthIndicator(
      { execute } as unknown as NodePgDatabase<typeof schema>,
      new HealthIndicatorService(),
    );

    const result = (await indicator.isHealthy()) as DatabaseHealthResult;

    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.database.status).toBe('up');
  });

  it('查询失败时返回 down，而不是让健康接口抛未处理异常', async () => {
    const execute = jest
      .fn<() => Promise<unknown>>()
      .mockRejectedValue(new Error('connection refused'));
    const indicator = new DatabaseHealthIndicator(
      { execute } as unknown as NodePgDatabase<typeof schema>,
      new HealthIndicatorService(),
    );

    const result = (await indicator.isHealthy()) as DatabaseHealthResult;

    expect(result.database.status).toBe('down');
    expect(result.database.message).toContain('connection refused');
  });
});
