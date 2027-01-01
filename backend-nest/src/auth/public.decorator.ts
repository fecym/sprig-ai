import { SetMetadata } from '@nestjs/common';

/** 标记无需 JWT 登录即可访问的接口元数据键。 */
export const IS_PUBLIC_KEY = 'isPublic';

/**
 * 跳过全局 JwtAuthGuard。
 *
 * 全局 Guard 默认保护所有接口，只有注册、登录、健康检查、教学 demo 等明确
 * 需要公开的接口才使用 @Public()。
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
