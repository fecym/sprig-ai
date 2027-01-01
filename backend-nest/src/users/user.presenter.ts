import type { UserEntity, UserStatus } from './user.model';

/** 查询用户公开资料时的安全字段集合，明确排除 passwordHash。 */
export type UserProfile = Omit<UserEntity, 'passwordHash'>;

/**
 * 返回给前端的用户结构。
 *
 * 这里刻意不包含 passwordHash，Controller、AuthGuard 和 request.user 都只能
 * 使用这个安全结构，避免数据库敏感字段泄露。
 */
export interface UserOut {
  id: string;
  username: string | null;
  phone: string | null;
  displayName: string;
  avatarUrl: string | null;
  status: UserStatus;
  createdAt: Date;
}

/** 把数据库实体转换为可以安全返回给前端或放进 Request 的用户对象。 */
export function toUserOut(user: UserProfile): UserOut {
  return {
    id: user.id,
    username: user.username,
    phone: user.phone,
    displayName: user.displayName ?? user.username ?? user.phone ?? '用户',
    avatarUrl: user.avatarUrl ?? null,
    status: user.status,
    createdAt: user.createdAt,
  };
}
