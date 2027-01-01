import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { JwtService, JwtVerifyOptions, JwtSignOptions } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import type { AppConfig } from '../config/env';
import { schema } from '../database/schema';
import { users } from '../users/user.model';
import type { UserProfile } from '../users/user.presenter';
import { userTokens, type UserTokenEntity } from './auth-token.model';

/** JWT 中允许出现的业务 claim，禁止放入手机号、密码等敏感信息。 */
interface AccessTokenPayload {
  sub?: unknown;
  jti?: unknown;
  iat?: unknown;
  exp?: unknown;
}

/** 鉴权联表查询结果：包含 token 校验字段和安全用户资料。 */
type AuthenticatedUserRow = UserProfile &
  Pick<UserTokenEntity, 'jti' | 'expiresAt'>;

const uuidSchema = z.string().uuid();

/**
 * 把 JWT_EXPIRES_IN 转换为秒数。
 *
 * 支持纯秒数，以及 30m、12h、1d 这类常见简写。
 */
export function parseJwtExpiresInToSeconds(value: string): number {
  const match = /^([1-9]\d*)([smhd])?$/.exec(value.trim());
  if (!match) {
    throw new Error('JWT_EXPIRES_IN 格式应为 1d、12h、30m 或秒数');
  }

  const amount = Number(match[1]);
  const unit = match[2] ?? 's';
  const multiplier = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 24 * 60 * 60,
  }[unit] as number;
  const seconds = amount * multiplier;

  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 365 * 86400) {
    throw new Error('JWT_EXPIRES_IN 必须在 1 秒到 365 天之间');
  }
  return seconds;
}

/**
 * JWT 与 user_tokens 单会话服务。
 *
 * 登录时：
 * 1. 生成 jti、iat、exp 并签发 JWT；
 * 2. 在事务中锁定 users 行；
 * 3. 更新已有 user_tokens 或插入新记录；
 * 4. 如果发现历史脏数据存在多条 token，会清理成唯一一条。
 */
@Injectable()
export class AuthTokenService {
  private readonly expiresInSeconds: number;

  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly jwtService: JwtService,
    configService: ConfigService<AppConfig, true>,
  ) {
    this.expiresInSeconds = parseJwtExpiresInToSeconds(
      configService.getOrThrow('JWT_EXPIRES_IN'),
    );
  }

  /** 为指定用户签发 Access Token，并覆盖该用户唯一的 user_tokens 会话。 */
  async issueAccessToken(userId: string): Promise<string> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const jti = randomUUID();
    const exp = nowSeconds + this.expiresInSeconds;
    const expiresAt = new Date(exp * 1000);

    const payload = {
      sub: userId,
      jti,
      iat: nowSeconds,
      exp,
    };

    // 先签发成功，再写数据库；如果签名失败，不会破坏用户原来的有效会话。
    const signOptions: JwtSignOptions = { algorithm: 'HS256' };
    const accessToken = await this.jwtService.signAsync(payload, signOptions);

    await this.persistSingleSession(userId, jti, expiresAt);
    return accessToken;
  }

  /** 校验 JWT 签名、过期时间和必要 claim；与 Python 端保持完全一致。 */
  async verifyAccessToken(
    token: string,
  ): Promise<{ userId: string; jti: string }> {
    try {
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
        token,
        { algorithms: ['HS256'] } as JwtVerifyOptions,
      );

      if (
        typeof payload.sub !== 'string' ||
        typeof payload.jti !== 'string' ||
        typeof payload.iat !== 'number' ||
        typeof payload.exp !== 'number' ||
        !uuidSchema.safeParse(payload.sub).success
      ) {
        throw new AppError({
          code: ErrorCode.AUTH_TOKEN_INVALID,
          message: '登录凭证格式不正确',
        });
      }

      return { userId: payload.sub, jti: payload.jti };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (isJwtExpiredError(error)) {
        throw new AppError({
          code: ErrorCode.AUTH_TOKEN_EXPIRED,
          message: '登录已过期，请重新登录',
        });
      }
      throw new AppError({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: '登录凭证无效',
      });
    }
  }

  /**
   * 用一次 JOIN 查询同时校验会话并加载当前用户安全资料。
   *
   * 之前 Guard 要分别查询 user_tokens 和 users；现在合并成一条 SQL，
   * 并且不查询 password_hash，既减少数据库往返，也不把密码哈希读入请求上下文。
   */
  async resolveAuthenticatedUser(
    userId: string,
    jti: string,
  ): Promise<UserProfile> {
    const rows: AuthenticatedUserRow[] = await this.db
      .select({
        jti: userTokens.jti,
        expiresAt: userTokens.expiresAt,
        id: users.id,
        username: users.username,
        phone: users.phone,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        status: users.status,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(userTokens)
      .innerJoin(users, eq(users.id, userTokens.userId))
      .where(eq(userTokens.userId, userId))
      .limit(2);

    // 单账号单会话必须恰好一条；0 条表示已退出/用户不存在，多条表示异常脏数据。
    if (rows.length !== 1) {
      throw this.createSessionRevokedError();
    }

    const row = rows[0];
    if (row.jti !== jti) {
      throw this.createSessionRevokedError();
    }

    if (row.expiresAt.getTime() <= Date.now()) {
      throw new AppError({
        code: ErrorCode.AUTH_TOKEN_EXPIRED,
        message: '登录已过期，请重新登录',
      });
    }

    return {
      id: row.id,
      username: row.username,
      phone: row.phone,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /** 退出登录：删除该用户全部当前会话记录，使旧 JWT 立即失效。 */
  async revoke(userId: string): Promise<void> {
    await this.db.delete(userTokens).where(eq(userTokens.userId, userId));
  }

  /**
   * 写入单会话记录。
   *
   * 现有物理表没有 user_id 唯一约束，所以先 `FOR UPDATE` 锁定 users 行，
   * 让同一用户的并发登录串行执行，再查询/更新 user_tokens，避免产生两条记录。
   */
  private async persistSingleSession(
    userId: string,
    jti: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [lockedUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
        .for('update');

      if (!lockedUser) {
        throw new AppError({
          code: ErrorCode.AUTH_SESSION_REVOKED,
          message: '用户不存在，无法创建登录会话',
        });
      }

      const sessions: Array<Pick<UserTokenEntity, 'id'>> = await tx
        .select({ id: userTokens.id })
        .from(userTokens)
        .where(eq(userTokens.userId, userId))
        .for('update');

      if (sessions.length === 1) {
        await tx
          .update(userTokens)
          .set({ jti, expiresAt })
          .where(eq(userTokens.id, sessions[0].id));
        return;
      }

      // 兼容历史脏数据：一个用户存在多条记录时，先清理再创建唯一记录。
      if (sessions.length > 1) {
        await tx.delete(userTokens).where(eq(userTokens.userId, userId));
      }

      await tx.insert(userTokens).values({
        id: randomUUID(),
        userId,
        jti,
        expiresAt,
      });
    });
  }

  private createSessionRevokedError(): AppError {
    return new AppError({
      code: ErrorCode.AUTH_SESSION_REVOKED,
      message: '登录状态已失效，请重新登录',
    });
  }
}

/** jsonwebtoken 在过期时抛出 name=TokenExpiredError 的错误。 */
function isJwtExpiredError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'TokenExpiredError'
  );
}
