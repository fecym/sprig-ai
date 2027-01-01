import { describe, expect, it, jest } from '@jest/globals';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { AppConfig } from '../config/env';
import { schema } from '../database/schema';
import {
  AuthTokenService,
  parseJwtExpiresInToSeconds,
} from './auth-token.service';

const userId = '7f78b4f8-ee33-4aa9-9be9-403346182e5a';

function createService(jwtService: { verifyAsync: jest.Mock }) {
  const configService = {
    getOrThrow: jest.fn(() => '1d'),
  };

  // verifyAccessToken 不访问数据库，因此这里只需要满足构造函数类型。
  return new AuthTokenService(
    {} as NodePgDatabase<typeof schema>,
    jwtService as unknown as JwtService,
    configService as unknown as ConfigService<AppConfig, true>,
  );
}

describe('AuthTokenService 关键逻辑', () => {
  it('JWT 过期时间支持秒数、分钟、小时和天', () => {
    expect(parseJwtExpiresInToSeconds('90')).toBe(90);
    expect(parseJwtExpiresInToSeconds('30m')).toBe(1800);
    expect(parseJwtExpiresInToSeconds('12h')).toBe(43200);
    expect(parseJwtExpiresInToSeconds('1d')).toBe(86400);
    expect(() => parseJwtExpiresInToSeconds('forever')).toThrow();
  });

  it('JWT 验签返回 sub/jti，并区分过期和非法凭证', async () => {
    const jwtService = {
      verifyAsync: jest.fn<(...args: any[]) => Promise<any>>(),
    };
    const service = createService(jwtService);
    jwtService.verifyAsync.mockResolvedValueOnce({
      sub: userId,
      jti: 'jti-001',
      iat: 1_700_000_000,
      exp: 1_700_086_400,
    });

    await expect(service.verifyAccessToken('valid-token')).resolves.toEqual({
      userId,
      jti: 'jti-001',
    });

    jwtService.verifyAsync.mockRejectedValueOnce(
      Object.assign(new Error('expired'), { name: 'TokenExpiredError' }),
    );
    await expect(
      service.verifyAccessToken('expired-token'),
    ).rejects.toMatchObject({ code: 11002 });

    jwtService.verifyAsync.mockRejectedValueOnce(new Error('bad signature'));
    await expect(service.verifyAccessToken('bad-token')).rejects.toMatchObject({
      code: 11001,
    });
  });
});
