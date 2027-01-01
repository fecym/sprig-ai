import { userTokens } from '../../auth/auth-token.model';
import { demoNotes } from '../../demo-notes/demo-note.model';
import { users } from '../../users/user.model';

/**
 * Drizzle 运行时 Schema 统一出口。
 *
 * 这里包含当前 Nest 运行时会查询的全部表：
 * - demoNotes：Nest 拥有的教学表；
 * - users / userTokens：当前由 Alembic 管理物理结构，Nest 只通过 Drizzle 读写。
 *
 * 注意：这个聚合对象只用于运行时类型，不代表 drizzle-kit 自动接管所有迁移。
 * 迁移输入由 drizzle.config.ts 的显式 schema 列表控制。
 */
export const schema = {
  demoNotes,
  users,
  userTokens,
} as const;
