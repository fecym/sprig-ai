import { describe, expect, it, jest } from '@jest/globals';
import type { UserEntity } from '../users/user.model';
import type { UserOut } from '../users/user.presenter';
import type { UserService } from '../users/user.service';
import type { AuthTokenService } from './auth-token.service';
import { AuthService } from './auth.service';
import type { PasswordService } from './password.service';

const userEntity: UserEntity = {
  id: '7f78b4f8-ee33-4aa9-9be9-403346182e5a',
  username: 'demo',
  phone: null,
  passwordHash: '$argon2id$hash',
  displayName: '演示用户',
  avatarUrl: null,
  status: 'active',
  createdAt: new Date('2026-12-27T12:00:00.000Z'),
  updatedAt: new Date('2026-12-27T12:00:00.000Z'),
};

const userOut: UserOut = {
  id: userEntity.id,
  username: userEntity.username,
  phone: userEntity.phone,
  displayName: '演示用户',
  avatarUrl: null,
  status: 'active',
  createdAt: userEntity.createdAt,
};

function createService() {
  const userService = {
    findForLogin: jest.fn<(identifier: string) => Promise<UserEntity | null>>(),
    createUser: jest.fn<(...args: unknown[]) => Promise<UserEntity>>(),
    toPublicUser: jest.fn((_user: UserEntity) => userOut),
  };
  const passwordService = {
    hash: jest.fn<(password: string) => Promise<string>>(),
    verify: jest.fn<(password: string, hash: string) => Promise<boolean>>(),
  };
  const authTokenService = {
    issueAccessToken: jest.fn<(userId: string) => Promise<string>>(),
    revoke: jest.fn<(userId: string) => Promise<void>>(),
  };

  return {
    service: new AuthService(
      userService as unknown as UserService,
      passwordService as unknown as PasswordService,
      authTokenService as unknown as AuthTokenService,
    ),
    userService,
    passwordService,
    authTokenService,
  };
}

describe('AuthService', () => {
  it('注册时先哈希密码，再交给 UserService 创建用户', async () => {
    const { service, userService, passwordService } = createService();
    passwordService.hash.mockResolvedValue('$argon2id$new-hash');
    userService.createUser.mockResolvedValue(userEntity);

    await expect(
      service.register({
        username: 'demo',
        phone: undefined,
        displayName: '演示用户',
        password: 'sprig1234',
      }),
    ).resolves.toEqual(userOut);

    expect(passwordService.hash).toHaveBeenCalledWith('sprig1234');
    expect(userService.createUser).toHaveBeenCalledWith({
      username: 'demo',
      phone: undefined,
      passwordHash: '$argon2id$new-hash',
      displayName: '演示用户',
    });
  });

  it('用户名或手机号登录成功后签发唯一 access token', async () => {
    const { service, userService, passwordService, authTokenService } =
      createService();
    userService.findForLogin.mockResolvedValue(userEntity);
    passwordService.verify.mockResolvedValue(true);
    authTokenService.issueAccessToken.mockResolvedValue('access-token');

    await expect(
      service.login({ username: '13800138000', password: 'sprig1234' }),
    ).resolves.toEqual({ accessToken: 'access-token', user: userOut });

    expect(userService.findForLogin).toHaveBeenCalledWith('13800138000');
    expect(authTokenService.issueAccessToken).toHaveBeenCalledWith(
      userEntity.id,
    );
  });

  it('密码错误时返回 AUTH_INVALID_CREDENTIALS，不签发 token', async () => {
    const { service, userService, passwordService, authTokenService } =
      createService();
    userService.findForLogin.mockResolvedValue(userEntity);
    passwordService.verify.mockResolvedValue(false);

    await expect(
      service.login({ username: 'demo', password: 'wrong-password' }),
    ).rejects.toMatchObject({ code: 11000 });
    expect(authTokenService.issueAccessToken).not.toHaveBeenCalled();
  });

  it('禁用账号登录也返回统一凭证错误，避免账号枚举', async () => {
    const { service, userService, passwordService, authTokenService } =
      createService();
    userService.findForLogin.mockResolvedValue({
      ...userEntity,
      status: 'disabled',
    });
    passwordService.verify.mockResolvedValue(true);

    await expect(
      service.login({ username: 'demo', password: 'sprig1234' }),
    ).rejects.toMatchObject({ code: 11000 });
    expect(authTokenService.issueAccessToken).not.toHaveBeenCalled();
  });

  it('退出登录会吊销当前用户唯一会话', async () => {
    const { service, authTokenService } = createService();

    await service.logout(userEntity.id);

    expect(authTokenService.revoke).toHaveBeenCalledWith(userEntity.id);
  });
});
