import {
  boolean,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { timestamps } from '../database/columns/timestamps';

/**
 * 示例模块的数据库 Model。
 *
 * 表名特意使用 nest_demo_notes，而不是现有 FastAPI 的 demo_notes，
 * 这样两个后端可以共用同一个 PostgreSQL 数据库而不会发生表冲突。
 *
 * TypeScript 字段使用 camelCase，数据库列显式声明为 snake_case；
 * 这与项目“数据库下划线、接口驼峰”的约定一致。
 */
export const demoNotes = pgTable(
  'nest_demo_notes',
  {
    /** UUID 主键，由 PostgreSQL 的 gen_random_uuid() 生成。 */
    id: uuid('id').primaryKey().defaultRandom(),
    /** 示例标题，最大 100 个字符；数据库唯一索引负责最终查重兜底。 */
    title: varchar('title', { length: 100 }).notNull(),
    /** 示例正文，默认空字符串。 */
    content: text('content').notNull().default(''),
    /** 是否发布，默认 false。 */
    isPublished: boolean('is_published').notNull().default(false),
    // 所有表统一包含 createdAt / updatedAt，避免每个 Model 重复声明。
    ...timestamps(),
  },
  (table) => [uniqueIndex('ux_nest_demo_notes_title').on(table.title)],
);

/** 查询数据库后得到的完整记录类型。 */
export type DemoNoteEntity = typeof demoNotes.$inferSelect;

/** 插入数据库时允许传入的字段类型。 */
export type NewDemoNote = typeof demoNotes.$inferInsert;
