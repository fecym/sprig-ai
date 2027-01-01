import { pgTable, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { timestamps } from '../database/columns/timestamps';

/** 用户账号状态；第一阶段只区分正常和禁用。 */
export type UserStatus = 'active' | 'disabled';

/**
 * users 表 Drizzle Model。
 *
 * 字段严格匹配当前 PostgreSQL 中由 Alembic 管理的 users 表：
 * - id 没有数据库默认值，由 UserService 在应用侧生成 UUID；
 * - username / phone 都允许 NULL，但业务层保证至少填写一个；
 * - 唯一约束名称与现有数据库保持一致，避免后续 introspect 时产生无意义差异。
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    username: varchar('username', { length: 50 }),
    phone: varchar('phone', { length: 20 }),
    passwordHash: varchar('password_hash').notNull(),
    displayName: varchar('display_name', { length: 50 }),
    avatarUrl: varchar('avatar_url'),
    status: varchar('status', { length: 20 }).$type<UserStatus>().notNull(),
    ...timestamps(),
  },
  (table) => [
    unique('users_username_key').on(table.username),
    unique('users_phone_key').on(table.phone),
  ],
);

/** 从数据库查询得到的完整用户实体，仅供 Service 内部使用。 */
export type UserEntity = typeof users.$inferSelect;

/** 插入 users 表时允许传入的字段类型。 */
export type NewUser = typeof users.$inferInsert;
