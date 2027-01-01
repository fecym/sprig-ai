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
    findForLogin: jest.fn<(...args: any[]) => Promise<UserEntity | null>>(),
    createUser: jest.fn<(...args: any[]) => Promise<UserEntity>>(),
    toPublicUser: jest.fn<(...args: any[]) => UserOut>(() => userOut),
  };
  const passwordService = {
    hash: jest.fn<(...args: any[]) => Promise<string>>(),
    verify: jest.fn<(...args: any[]) => Promise<boolean>>(),
  };
  const authTokenService = {
    issueAccessToken: jest.fn<(...args: any[]) => Promise<string>>(),
    revoke: jest.fn<(...args: any[]) => Promise<void>>(),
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

describe('AuthService 关键流程', () => {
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
    expect(userService.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: '$argon2id$new-hash' }),
    );
  });

  it('登录成功签发 token，密码错误时不签发 token', async () => {
    const { service, userService, passwordService, authTokenService } =
      createService();
    userService.findForLogin.mockResolvedValue(userEntity);
    passwordService.verify.mockResolvedValueOnce(true);
    authTokenService.issueAccessToken.mockResolvedValue('access-token');

    await expect(
      service.login({ username: 'demo', password: 'sprig1234' }),
    ).resolves.toEqual({ accessToken: 'access-token', user: userOut });
    expect(authTokenService.issueAccessToken).toHaveBeenCalledWith(
      userEntity.id,
    );

    authTokenService.issueAccessToken.mockClear();
    passwordService.verify.mockResolvedValueOnce(false);
    await expect(
      service.login({ username: 'demo', password: 'wrong-password' }),
    ).rejects.toMatchObject({ code: 11000 });
    expect(authTokenService.issueAccessToken).not.toHaveBeenCalled();
  });
});
