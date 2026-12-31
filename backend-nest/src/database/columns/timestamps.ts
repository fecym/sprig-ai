import { timestamp } from 'drizzle-orm/pg-core';

/**
 * 实际创建列 Builder 的私有工厂。
 *
 * 单独抽出来是为了通过 ReturnType 得到精确的列类型，再给 timestamps()
 * 声明稳定的返回类型，降低 WebStorm/IntelliJ 对展开泛型对象时的误判。
 */
function createTimestampColumns() {
  return {
    /** 创建时间，数据库列固定为 created_at。 */
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),

    /** 更新时间，数据库列固定为 updated_at。 */
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  };
}

/** timestamps() 的精确返回类型，保留 notNull、default 和 $onUpdate 的推导信息。 */
export type TimestampColumns = ReturnType<typeof createTimestampColumns>;

/**
 * 所有表统一使用的审计时间列。
 *
 * 返回函数而不是共享常量对象，是为了让每个 Model 都创建独立的列 Builder，
 * 避免多个表复用同一组可变 Builder 实例。
 *
 * - createdAt：插入时由数据库默认生成；
 * - updatedAt：插入时由数据库默认生成，通过 Drizzle 更新时自动刷新。
 *
 * 数据库列统一使用 snake_case，TypeScript 属性统一使用 camelCase。
 */
export function timestamps(): TimestampColumns {
  return createTimestampColumns();
}
