import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import { UserService } from '../users/user.service';
import { AuthTokenService } from './auth-token.service';
import type { AuthenticatedRequest } from './current-user.decorator';
import { IS_PUBLIC_KEY } from './public.decorator';

/**
 * 全局 JWT 鉴权 Guard。
 *
 * 校验顺序：
 * 1. 检查 @Public()；
 * 2. 读取 Authorization: Bearer <token>；
 * 3. 校验 JWT 签名、过期时间和 sub/jti/iat/exp claim；
 * 4. 校验 user_tokens 中 jti 与数据库过期时间；
 * 5. 加载用户并确认 status=active；
 * 6. 把安全 UserOut 写入 request.user。
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authTokenService: AuthTokenService,
    private readonly userService: UserService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & AuthenticatedRequest>();

    const token = this.extractBearerToken(request);
    const { userId, jti } =
      await this.authTokenService.verifyAccessToken(token);
    // 一次 JOIN 同时校验 user_tokens 并取得当前用户安全资料。
    const user = await this.authTokenService.resolveAuthenticatedUser(
      userId,
      jti,
    );

    this.userService.assertActive(user);
    request.user = this.userService.toPublicUser(user);
    return true;
  }

  /** 从 Authorization 请求头中读取 Bearer Token。 */
  private extractBearerToken(request: Request): string {
    const authorization = request.headers.authorization;
    if (!authorization) {
      throw new AppError({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: '请先登录',
      });
    }

    const [scheme, token] = authorization.trim().split(/\s+/);
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new AppError({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: '登录凭证格式不正确',
      });
    }

    return token;
  }
}
