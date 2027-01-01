import { Injectable } from '@nestjs/common';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import type { UserOut } from '../users/user.presenter';
import { UserService } from '../users/user.service';
import { AuthTokenService } from './auth-token.service';
import type { AuthSession, LoginInput, RegisterInput } from './auth.schema';
import { PasswordService } from './password.service';

/**
 * 认证业务编排 Service。
 *
 * 依赖方向固定为 AuthService -> UserService + PasswordService + AuthTokenService。
 * 用户资料只由 UserService 管理，JWT 和 user_tokens 只由 AuthTokenService 管理。
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly passwordService: PasswordService,
    private readonly authTokenService: AuthTokenService,
  ) {}

  /** 注册用户：先做密码哈希，再交给 UserService 完成用户写入。 */
  async register(input: RegisterInput): Promise<UserOut> {
    const passwordHash = await this.passwordService.hash(input.password);
    const user = await this.userService.createUser({
      username: input.username,
      phone: input.phone,
      passwordHash,
      displayName: input.displayName,
    });
    return this.userService.toPublicUser(user);
  }

  /** 支持用户名或手机号登录，成功后签发唯一 Access Token。 */
  async login(input: LoginInput): Promise<AuthSession> {
    const user = await this.userService.findForLogin(input!.username);

    // 用户不存在、密码错误或账号禁用都返回同一错误，避免账号枚举。
    if (!user || user.status !== 'active') {
      throw this.createInvalidCredentialsError();
    }

    const passwordValid = await this.passwordService.verify(
      input.password,
      user.passwordHash,
    );
    if (!passwordValid) {
      throw this.createInvalidCredentialsError();
    }

    const accessToken = await this.authTokenService.issueAccessToken(user.id);
    return {
      accessToken,
      user: this.userService.toPublicUser(user),
    };
  }

  /** 退出登录：清空当前用户唯一的 user_tokens 记录。 */
  async logout(userId: string): Promise<void> {
    await this.authTokenService.revoke(userId);
  }

  private createInvalidCredentialsError(): AppError {
    return new AppError({
      code: ErrorCode.AUTH_INVALID_CREDENTIALS,
      message: '用户名/手机号或密码错误',
    });
  }
}
