import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, or, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import { schema } from '../database/schema';
import { toUserOut, type UserOut, type UserProfile } from './user.presenter';
import { users, type UserEntity } from './user.model';
import type { UpdateProfileInput } from './user.schema';

/** AuthService 创建用户时传入的数据，密码哈希已经由 PasswordService 生成。 */
export interface CreateUserData {
  username?: string;
  phone?: string;
  passwordHash: string;
  displayName?: string;
  avatarUrl?: string | null;
}

/**
 * 用户资料与用户数据查询 Service。
 *
 * 职责边界：
 * - 管理 users 表读写和字段规范化；
 * - 为 AuthService 提供登录用户查询；
 * - 为 AuthGuard 提供当前用户查询和状态校验；
 * - 返回给控制器前转换为不含 passwordHash 的 UserOut。
 */
@Injectable()
export class UserService {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  /** 按 ID 查询用户；不存在时返回 null，由调用方决定抛什么业务异常。 */
  async findById(id: string): Promise<UserEntity | null> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return user ?? null;
  }

  /**
   * 按统一登录标识查询用户。
   *
   * 用户名注册时统一转小写、手机号统一清理格式，因此登录时只需 trim，
   * 然后直接对两个有索引的列做 OR 等值查询。
   */
  async findForLogin(identifier: string): Promise<UserEntity | null> {
    const normalizedIdentifier = identifier.trim();

    const [user] = await this.db
      .select()
      .from(users)
      .where(
        or(
          eq(users.username, normalizedIdentifier),
          eq(users.phone, normalizedIdentifier),
        ),
      )
      .limit(1);

    return user ?? null;
  }

  /** 注册写入用户；唯一索引负责并发注册的最终兜底。 */
  async createUser(input: CreateUserData): Promise<UserEntity> {
    const username = this.normalizeUsername(input.username);
    const phone = this.normalizePhone(input.phone);

    if (!username && !phone) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '用户名和手机号至少填写一个',
      });
    }

    // 交叉检查 username / phone 两列：注册时的用户名和手机号都不能与任意
    // 已有用户的用户名或手机号冲突，避免登录 OR 查询出现跨字段歧义。
    const identityValues = [username, phone].filter(
      (value): value is string => value !== null,
    );
    const identityConditions: SQL[] = identityValues.flatMap((value) => [
      eq(users.username, value),
      eq(users.phone, value),
    ]);
    const identityFilter = or(...identityConditions);

    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(identityFilter)
      .limit(1);

    if (existing) {
      throw this.createDuplicateError();
    }

    const displayName =
      input.displayName?.trim() || username || phone || '用户';

    try {
      const [created] = await this.db
        .insert(users)
        .values({
          // 现有 users.id 没有数据库默认值，必须由应用侧生成。
          id: randomUUID(),
          username,
          phone,
          passwordHash: input.passwordHash,
          displayName,
          avatarUrl: input.avatarUrl ?? null,
          status: 'active',
        })
        .returning();

      if (!created) {
        throw new AppError({
          code: ErrorCode.OPERATION_FAILED,
          message: '创建用户失败',
        });
      }

      return created;
    } catch (error) {
      if (isPostgresUniqueViolation(error)) {
        throw this.createDuplicateError();
      }
      throw error;
    }
  }

  /** 更新当前用户允许修改的资料字段。 */
  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
  ): Promise<UserOut> {
    const values: Partial<{
      displayName: string;
      avatarUrl: string | null;
    }> = {};

    if (input.displayName !== undefined) {
      const displayName = input.displayName.trim();
      if (!displayName) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          message: '展示名称不能为空',
        });
      }
      values.displayName = displayName;
    }

    if (input.avatarUrl !== undefined) {
      values.avatarUrl =
        input.avatarUrl === null ? null : input.avatarUrl.trim() || null;
    }

    if (Object.keys(values).length === 0) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '至少提供一个需要更新的字段',
      });
    }

    const [updated] = await this.db
      .update(users)
      .set(values)
      .where(eq(users.id, userId))
      .returning();

    if (!updated) {
      throw new AppError({
        code: ErrorCode.RESOURCE_NOT_FOUND,
        message: '用户不存在',
      });
    }

    return toUserOut(updated);
  }

  /** 把数据库实体转换成不含密码哈希的安全用户对象。 */
  toPublicUser(user: UserProfile): UserOut {
    return toUserOut(user);
  }

  /** 已登录用户被禁用时，在 AuthGuard 中统一抛出该业务异常。 */
  assertActive(user: Pick<UserEntity, 'status'>): void {
    if (user.status !== 'active') {
      throw new AppError({
        code: ErrorCode.ACCOUNT_DISABLED,
        message: '账号已被禁用',
      });
    }
  }

  /** 用户名统一清理首尾空格并转小写；不合法时抛出业务校验错误。 */
  private normalizeUsername(value: string | undefined): string | null {
    if (value === undefined || value.trim() === '') {
      return null;
    }

    const normalized = value.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{2,49}$/.test(normalized)) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '用户名需以字母开头，只能包含字母、数字和下划线，长度 3～50',
      });
    }
    return normalized;
  }

  /** 手机号只保留数字和可选的国家码前缀 +，匹配现有前端 11 位手机号输入。 */
  private normalizePhone(value: string | undefined): string | null {
    if (value === undefined || value.trim() === '') {
      return null;
    }

    const normalized = value.trim().replace(/[\s-]/g, '');
    if (!/^\+?\d{6,20}$/.test(normalized)) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '手机号格式不正确',
      });
    }
    return normalized;
  }

  private createDuplicateError(): AppError {
    return new AppError({
      code: ErrorCode.RESOURCE_ALREADY_EXISTS,
      message: '用户名或手机号已存在',
    });
  }
}

/** PostgreSQL 唯一约束错误码为 23505，Drizzle 可能把原始错误包在 cause 中。 */
function isPostgresUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as { code?: unknown; cause?: unknown };
  if (candidate.code === '23505') {
    return true;
  }
  return candidate.cause ? isPostgresUniqueViolation(candidate.cause) : false;
}
