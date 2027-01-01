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

type MockFn = ReturnType<typeof jest.fn<(...args: any[]) => any>>;

/** 构造支持 Drizzle 链式调用的 select mock。 */
function createSelectChain(finalMethod: string, result: unknown) {
  const chain: Record<string, MockFn> = {};
  for (const method of ['from', 'innerJoin', 'where', 'limit', 'for']) {
    chain[method] = jest.fn<(...args: any[]) => any>();
  }
  for (const method of ['from', 'innerJoin', 'where', 'limit']) {
    chain[method]?.mockReturnValue(chain);
  }
  chain[finalMethod]?.mockResolvedValue(result);
  return chain;
}

function createService() {
  const jwtService = {
    signAsync: jest.fn<(...args: any[]) => Promise<string>>(),
    verifyAsync: jest.fn<(...args: any[]) => Promise<unknown>>(),
  };
  const configService = {
    getOrThrow: jest.fn<(...args: any[]) => any>((key: keyof AppConfig) => {
      if (key === 'JWT_EXPIRES_IN') return '1d';
      return undefined;
    }),
  };
  const db = {
    select: jest.fn<(...args: any[]) => any>(),
    delete: jest.fn<(...args: any[]) => any>(),
    transaction: jest.fn<(...args: any[]) => any>(),
  };

  return {
    service: new AuthTokenService(
      db as unknown as NodePgDatabase<typeof schema>,
      jwtService as unknown as JwtService,
      configService as unknown as ConfigService<AppConfig, true>,
    ),
    db,
    jwtService,
  };
}

describe('parseJwtExpiresInToSeconds', () => {
  it('支持秒数、分钟、小时和天', () => {
    expect(parseJwtExpiresInToSeconds('90')).toBe(90);
    expect(parseJwtExpiresInToSeconds('30m')).toBe(1800);
    expect(parseJwtExpiresInToSeconds('12h')).toBe(43200);
    expect(parseJwtExpiresInToSeconds('1d')).toBe(86400);
  });

  it('拒绝非法格式和超长过期时间', () => {
    expect(() => parseJwtExpiresInToSeconds('forever')).toThrow();
    expect(() => parseJwtExpiresInToSeconds('400d')).toThrow();
  });
});

describe('AuthTokenService', () => {
  it('签发 token 时生成 jti、写入单会话记录，并保存数据库过期时间', async () => {
    const { service, db, jwtService } = createService();
    jwtService.signAsync.mockResolvedValue('signed-jwt');

    const userLockChain = createSelectChain('for', [{ id: userId }]);
    const sessionsChain = createSelectChain('for', []);
    const insertChain = {
      values: jest
        .fn<(...args: any[]) => Promise<void>>()
        .mockResolvedValue(undefined),
    };

    const tx = {
      select: jest
        .fn<(...args: any[]) => any>()
        .mockReturnValueOnce(userLockChain)
        .mockReturnValueOnce(sessionsChain),
      insert: jest.fn<(...args: any[]) => any>().mockReturnValue(insertChain),
      update: jest.fn<(...args: any[]) => any>(),
      delete: jest.fn<(...args: any[]) => any>(),
    };
    db.transaction.mockImplementation(
      async (callback: (value: typeof tx) => Promise<void>) => callback(tx),
    );

    await expect(service.issueAccessToken(userId)).resolves.toBe('signed-jwt');

    // 只允许 Python 端同样使用的四个 claim，避免两端 token 结构漂移。
    expect(jwtService.signAsync).toHaveBeenCalledWith(
      {
        sub: userId,
        jti: expect.any(String),
        iat: expect.any(Number),
        exp: expect.any(Number),
      },
      { algorithm: 'HS256' },
    );
    expect(insertChain.values).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.any(String),
        userId,
        jti: expect.any(String),
        expiresAt: expect.any(Date),
      }),
    );
  });

  it('用户已有唯一会话时覆盖原记录的 jti 和 expiresAt', async () => {
    const { service, db, jwtService } = createService();
    jwtService.signAsync.mockResolvedValue('signed-jwt');

    const userLockChain = createSelectChain('for', [{ id: userId }]);
    const sessionsChain = createSelectChain('for', [{ id: 'session-id' }]);
    const updateChain = {
      set: jest.fn<(...args: any[]) => any>(),
      where: jest
        .fn<(...args: any[]) => Promise<void>>()
        .mockResolvedValue(undefined),
    };
    updateChain.set.mockReturnValue(updateChain);
    const tx = {
      select: jest
        .fn<(...args: any[]) => any>()
        .mockReturnValueOnce(userLockChain)
        .mockReturnValueOnce(sessionsChain),
      insert: jest.fn<(...args: any[]) => any>(),
      update: jest.fn<(...args: any[]) => any>().mockReturnValue(updateChain),
      delete: jest.fn<(...args: any[]) => any>(),
    };
    db.transaction.mockImplementation(
      async (callback: (value: typeof tx) => Promise<void>) => callback(tx),
    );

    await service.issueAccessToken(userId);

    expect(tx.update).toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('一次 JOIN 查询同时校验会话并返回安全用户资料', async () => {
    const { service, db } = createService();
    const profile = {
      id: userId,
      username: 'demo',
      phone: null,
      displayName: '演示用户',
      avatarUrl: null,
      status: 'active',
      createdAt: new Date('2026-12-27T12:00:00.000Z'),
      updatedAt: new Date('2026-12-27T12:00:00.000Z'),
    };
    const chain = createSelectChain('limit', [
      {
        jti: 'expected-jti',
        expiresAt: new Date(Date.now() + 60_000),
        ...profile,
      },
    ]);
    db.select.mockReturnValue(chain);

    await expect(
      service.resolveAuthenticatedUser(userId, 'expected-jti'),
    ).resolves.toEqual(profile);
    await expect(
      service.resolveAuthenticatedUser(userId, 'old-jti'),
    ).rejects.toMatchObject({ code: 11003 });
  });

  it('数据库会话为空或过期时返回对应业务码', async () => {
    const { service, db } = createService();
    db.select.mockReturnValue(createSelectChain('limit', []));
    await expect(
      service.resolveAuthenticatedUser(userId, 'any-jti'),
    ).rejects.toMatchObject({ code: 11003 });

    db.select.mockReturnValue(
      createSelectChain('limit', [
        {
          jti: 'expired-jti',
          expiresAt: new Date(Date.now() - 1_000),
          id: userId,
          username: 'demo',
          phone: null,
          displayName: '演示用户',
          avatarUrl: null,
          status: 'active',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]),
    );
    await expect(
      service.resolveAuthenticatedUser(userId, 'expired-jti'),
    ).rejects.toMatchObject({ code: 11002 });
  });

  it('JWT 验签失败时区分过期和非法凭证', async () => {
    const { service, jwtService } = createService();

    jwtService.verifyAsync.mockRejectedValue(
      Object.assign(new Error('expired'), { name: 'TokenExpiredError' }),
    );
    await expect(
      service.verifyAccessToken('expired-token'),
    ).rejects.toMatchObject({ code: 11002 });

    jwtService.verifyAsync.mockRejectedValue(new Error('bad signature'));
    await expect(service.verifyAccessToken('bad-token')).rejects.toMatchObject({
      code: 11001,
    });
  });

  it('JWT 合法时返回 userId 和 jti', async () => {
    const { service, jwtService } = createService();
    jwtService.verifyAsync.mockResolvedValue({
      sub: userId,
      jti: 'jti-001',
      iat: 1_700_000_000,
      exp: 1_700_086_400,
    });

    await expect(service.verifyAccessToken('valid-token')).resolves.toEqual({
      userId,
      jti: 'jti-001',
    });
    expect(jwtService.verifyAsync).toHaveBeenCalledWith('valid-token', {
      algorithms: ['HS256'],
    });
  });
});
