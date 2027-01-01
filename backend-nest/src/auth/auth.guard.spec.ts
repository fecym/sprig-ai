import { describe, expect, it, jest } from '@jest/globals';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import type { UserOut, UserProfile } from '../users/user.presenter';
import type { UserService } from '../users/user.service';
import type { AuthTokenService } from './auth-token.service';
import { JwtAuthGuard } from './auth.guard';

const userProfile: UserProfile = {
  id: '7f78b4f8-ee33-4aa9-9be9-403346182e5a',
  username: 'demo',
  phone: null,
  displayName: '演示用户',
  avatarUrl: null,
  status: 'active',
  createdAt: new Date('2026-12-27T12:00:00.000Z'),
  updatedAt: new Date('2026-12-27T12:00:00.000Z'),
};

const userOut: UserOut = {
  id: userProfile.id,
  username: 'demo',
  phone: null,
  displayName: '演示用户',
  avatarUrl: null,
  status: 'active',
  createdAt: userProfile.createdAt,
};

function createGuard() {
  const reflector = {
    getAllAndOverride: jest
      .fn<(...args: any[]) => any>()
      .mockReturnValue(false),
  };
  const authTokenService = {
    verifyAccessToken: jest
      .fn<(...args: any[]) => Promise<any>>()
      .mockResolvedValue({
        userId: userProfile.id,
        jti: 'jti-001',
      }),
    resolveAuthenticatedUser: jest
      .fn<(...args: any[]) => Promise<any>>()
      .mockResolvedValue(userProfile),
  };
  const userService = {
    assertActive: jest.fn<(...args: any[]) => void>(),
    toPublicUser: jest.fn<(...args: any[]) => any>().mockReturnValue(userOut),
  };

  return {
    guard: new JwtAuthGuard(
      reflector as unknown as Reflector,
      authTokenService as unknown as AuthTokenService,
      userService as unknown as UserService,
    ),
    reflector,
    authTokenService,
    userService,
  };
}

function createContext(request: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => function testHandler() {},
    getClass: () => class TestController {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  it('@Public() 接口直接放行', async () => {
    const { guard, reflector, authTokenService } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(true);

    await expect(
      guard.canActivate(createContext({ headers: {} })),
    ).resolves.toBe(true);
    expect(authTokenService.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('缺少 Authorization 时返回 AUTH_TOKEN_INVALID', async () => {
    const { guard } = createGuard();

    await expect(
      guard.canActivate(createContext({ headers: {} })),
    ).rejects.toMatchObject({ code: ErrorCode.AUTH_TOKEN_INVALID });
  });

  it('合法 token 会把安全用户对象写入 request.user', async () => {
    const { guard, authTokenService, userService } = createGuard();
    const request = { headers: { authorization: 'Bearer valid-token' } };

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);

    expect(authTokenService.verifyAccessToken).toHaveBeenCalledWith(
      'valid-token',
    );
    expect(authTokenService.resolveAuthenticatedUser).toHaveBeenCalledWith(
      userProfile.id,
      'jti-001',
    );
    expect(request).toMatchObject({ user: userOut });
    expect(userService.assertActive).toHaveBeenCalledWith(userProfile);
  });

  it('用户被禁用时由 UserService 抛出 ACCOUNT_DISABLED', async () => {
    const { guard, userService } = createGuard();
    userService.assertActive.mockImplementation(() => {
      throw new AppError({
        code: ErrorCode.ACCOUNT_DISABLED,
        message: '账号已被禁用',
      });
    });

    await expect(
      guard.canActivate(
        createContext({ headers: { authorization: 'Bearer valid-token' } }),
      ),
    ).rejects.toMatchObject({ code: ErrorCode.ACCOUNT_DISABLED });
  });
});
