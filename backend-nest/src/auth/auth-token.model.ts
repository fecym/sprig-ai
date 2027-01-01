import { pgTable, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { timestamps } from '../database/columns/timestamps';
import { users } from '../users/user.model';

/**
 * user_tokens 表 Drizzle Model。
 *
 * 当前物理表由 Alembic 管理，因此字段严格匹配现有数据库：
 * - id 没有数据库默认值，由 AuthTokenService 在应用侧生成；
 * - user_id 唯一，数据库层保证一个用户只有一条当前会话；
 * - jti 唯一，保证当前 JWT 标识不会重复；
 * - 不保存 JWT 原文。
 *
 * 数据库唯一约束是单账号单会话的最终保障；AuthTokenService 在登录事务中
 * 仍会锁定 users 行，兼容历史数据和并发登录。
 */
export const userTokens = pgTable(
  'user_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    jti: varchar('jti').notNull(),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    ...timestamps(),
  },
  (table) => [
    unique('uq_user_tokens_user_id').on(table.userId),
    unique('uq_user_tokens_jti').on(table.jti),
  ],
);

/** 查询数据库后得到的完整会话记录类型。 */
export type UserTokenEntity = typeof userTokens.$inferSelect;

/** 插入 user_tokens 表时允许传入的字段类型。 */
export type NewUserToken = typeof userTokens.$inferInsert;
