import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import type { UserOut } from '../users/user.presenter';

/** JwtAuthGuard 会把安全用户对象写入 request.user。 */
export interface AuthenticatedRequest extends Request {
  user?: UserOut;
}

/**
 * 从当前请求读取 JwtAuthGuard 写入的用户。
 *
 * 正常受保护接口不会走到缺少 user 的分支；这里保留兜底异常，避免 Guard 配置错误时
 * 业务代码悄悄拿到 undefined。
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UserOut => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new AppError({
        code: ErrorCode.UNAUTHORIZED,
        message: '请先登录或重新登录',
      });
    }
    return request.user;
  },
);
