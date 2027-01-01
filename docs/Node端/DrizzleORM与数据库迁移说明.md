# Drizzle ORM 与数据库迁移说明

> 本文结合 `backend-nest/` 当前实际配置介绍 Drizzle ORM、数据库迁移（migration）以及 `drizzle-kit` 的使用。当前项目版本为 `drizzle-orm 0.45.4`、`drizzle-kit 0.31.11`、`@nestjs/drizzle 0.0.2`。

## 1. 先用两句话理解

### Drizzle ORM 是什么

Drizzle 是一个 TypeScript SQL ORM：

- 用 TypeScript 代码定义数据库表和约束；
- 根据表定义自动推导 TypeScript 类型；
- 用接近 SQL 的链式 API 写查询；
- 最终仍然生成明确的 PostgreSQL SQL，而不是隐藏 SQL。

可以把它理解为：

```text
Drizzle Model（表结构）
  + Drizzle Query Builder（查询写法）
  + TypeScript 类型推导
  + PostgreSQL 驱动 pg
```

### migrate 是什么

`migrate` 是“把数据库表结构升级到代码期望版本”的过程。

它不是：

- 迁移代码目录；
- 把数据从一张表搬到另一张表；
- 启动 NestJS 应用时自动创建所有表；
- 备份数据库。

它是：

- 把“这次表结构改了什么”保存成有顺序的 SQL 文件；
- 每次部署/启动前按顺序执行还没执行过的 SQL；
- 把执行记录写进数据库，避免重复执行；
- 让本地、测试、预发布、生产拥有同一套表结构。

一句话：

> Drizzle 负责“代码怎么定义表和查表”，migration 负责“数据库怎么安全升级到最新表结构”。

## 2. 为什么所有后端都有 migrate

假设项目第一版只有 `users` 表：

```sql
CREATE TABLE users (
  id uuid PRIMARY KEY,
  username varchar(50)
);
```

后来需求增加了 `phone` 字段。你在自己电脑上执行：

```sql
ALTER TABLE users ADD COLUMN phone varchar(20);
```

本地接口可以运行了，但会出现三个问题：

1. 同事拉取代码后，他的数据库没有 `phone`；
2. 测试环境的数据库也没有 `phone`；
3. 生产环境更不能由某个人手工登录数据库改表。

如果每个人、每个环境手工执行不同的 SQL，很快就会无法确定：

- 某列到底有没有？
- 某索引名字是不是一致？
- 生产现在处于第几版？
- 回滚时应该执行什么？

migration 就是解决这个问题：

```text
代码仓库中的迁移文件
  0000_create_users.sql
  0001_add_phone_to_users.sql
  0002_create_conversations.sql
  ...

执行 migrate
  → 按顺序读取迁移文件
  → 跳过已经执行过的迁移
  → 执行尚未执行的 SQL
  → 记录执行历史
```

### 2.1 migration 文件里通常是什么

最常见的是 DDL：

- `CREATE TABLE`
- `ALTER TABLE`
- `CREATE INDEX`
- `DROP INDEX`
- `ADD CONSTRAINT`
- `DROP COLUMN`

也可能包含经过审查的数据迁移 SQL，例如：

```sql
UPDATE users
SET status = 'active'
WHERE status IS NULL;
```

但“表结构迁移”和“业务数据填充”最好分开管理，后面会讲。

### 2.2 为什么数据库能知道哪些迁移执行过

每个迁移工具都有一张“迁移历史表”。

本项目 Drizzle 使用：

```text
schema：drizzle
table：__drizzle_migrations
```

实际字段：

| 字段 | 类型 | 作用 |
| --- | --- | --- |
| `id` | `integer` | 自增 ID |
| `hash` | `text` | 迁移 SQL 内容的 SHA-256 值 |
| `created_at` | `bigint` | 迁移在 journal 中的时间戳，用于排序和判断是否已执行 |

执行 `pnpm db:migrate` 时，Drizzle 会读取本地 `meta/_journal.json` 和 SQL 文件，再查询数据库中的 `drizzle.__drizzle_migrations`，只执行还没记录的迁移。

所以重复执行 `pnpm db:migrate` 是安全的：已经执行过的迁移会被跳过。

### 2.3 其他后端框架的 migrate 名称

概念一样，只是命令不同：

| 技术栈 | 生成迁移 | 执行迁移 | 迁移历史 |
| --- | --- | --- | --- |
| FastAPI + Alembic | `alembic revision --autogenerate` | `alembic upgrade head` | `alembic_version` |
| Django | `makemigrations` | `migrate` | `django_migrations` |
| Rails ActiveRecord | `rails generate migration` | `rails db:migrate` | `schema_migrations` |
| Prisma | `prisma migrate dev` | `prisma migrate deploy` | `_prisma_migrations` |
| TypeORM | `migration:generate` | `migration:run` | `migrations` 表 |
| Drizzle | `drizzle-kit generate` | `drizzle-kit migrate` | `drizzle.__drizzle_migrations` |

本项目现有 Python FastAPI 后端已经有 Alembic，NestJS 后端使用 Drizzle Kit，二者目标相同，但迁移历史表互相独立。

### 2.4 双后端过渡期特别注意

本项目同时存在：

```text
backend/       FastAPI + Alembic
backend-nest/  NestJS + Drizzle
```

Alembic 不知道 Drizzle 改了什么，Drizzle 也不知道 Alembic 改了什么。

因此过渡期必须遵守：

1. 同一张正式业务表只能由一个迁移工具负责结构变化；
2. 某个模块从 FastAPI 迁移到 NestJS 后，应明确由 Drizzle 接管该模块的表；
3. 不要用 `drizzle-kit introspect` 自动反向生成 Alembic 管理的全部表后直接执行；
4. 当前 Drizzle 只创建独立的 `nest_demo_notes`，和 Alembic 管理的 `demo_notes` 不冲突，这是刻意设计。

## 3. Drizzle 由哪几部分组成

### 3.1 运行时：`drizzle-orm`

`drizzle-orm` 是应用运行时依赖，Service 中使用：

```ts
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
```

它负责：

- 定义查询；
- 生成 PostgreSQL SQL；
- 绑定参数，防止 SQL 注入；
- 执行查询；
- 处理事务；
- 推导查询结果类型。

### 3.2 开发工具：`drizzle-kit`

`drizzle-kit` 是开发期命令行工具：

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:studio
```

它负责：

- 比较 Model 与迁移快照；
- 生成 SQL 迁移；
- 执行迁移；
- 检查迁移元数据；
- 打开数据查看界面；
- 从已有数据库反向生成 Model。

`drizzle-kit` 在 `devDependencies`，生产运行只需要 `drizzle-orm`、`pg` 和 `@nestjs/drizzle`。

### 3.3 PostgreSQL 驱动：`pg`

Drizzle 自己不实现 PostgreSQL 网络协议，而是使用 Node.js 的 `pg` 驱动建立连接池。

在当前项目中：

```text
DatabaseModule
  → @nestjs/drizzle
  → drizzle-orm/node-postgres
  → pg.Pool
  → PostgreSQL
```

## 4. 当前项目的 Drizzle 配置

### 4.1 `drizzle.config.ts`

当前配置文件：

```ts
import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    '缺少 DATABASE_URL。请先复制 .env.example 为 .env 并配置本地 PostgreSQL 连接串。',
  );
}

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/demo-notes/demo-note.model.ts'],
  out: './src/database/migrations',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
```

逐项解释：

| 配置 | 作用 |
| --- | --- |
| `dialect: 'postgresql'` | 告诉 Drizzle Kit 目标是 PostgreSQL，不是 MySQL、SQLite |
| `schema: ['./src/demo-notes/demo-note.model.ts']` | 显式列出由 Drizzle 负责迁移结构的 Model；当前只有 demoNotes |
| `out` | 生成的 SQL 和 meta 文件放在 `src/database/migrations` |
| `dbCredentials.url` | `migrate`、`push`、`studio` 等命令连接 PostgreSQL 使用 |
| `strict: true` | 开启严格交互/确认行为，降低误操作风险 |
| `verbose: true` | 输出更详细的执行信息 |

`import 'dotenv/config'` 让 Drizzle Kit 能读取 `backend-nest/.env`。

因此 `.env` 中的连接串必须是：

```dotenv
DATABASE_URL=postgresql://用户名:密码@localhost:5432/sprig_ai
```

不能直接复制 FastAPI 的异步驱动前缀：

```dotenv
# 错误：node-postgres / Drizzle Kit 不识别这个 scheme
DATABASE_URL=postgresql+asyncpg://用户名:密码@localhost:5432/sprig_ai
```

### 4.2 Model 文件为什么必须叫 `*.model.ts`

文件命名约定：

```text
任意模块目录下的 *.model.ts
```

Model 文件统一使用 `*.model.ts` 命名；但 `drizzle-kit` 是否生成迁移，取决于 `drizzle.config.ts` 的 `schema` 显式列表。当前项目的约定是：

```text
src/demo-notes/demo-note.model.ts   # 已加入 Drizzle 迁移配置
src/users/user.model.ts              # 当前由 Alembic 管理，暂不加入
src/auth/auth-token.model.ts         # 当前由 Alembic 管理，暂不加入
```

这些文件不会进入数据库 Schema：

```text
demo-note.service.ts
demo-note.schema.ts
demo-note.controller.ts
```

这也是为什么项目把数据库 Model 和 HTTP Schema 分开：

- `*.model.ts`：数据库表；
- `*.schema.ts`：HTTP 请求校验；
- `*.service.ts`：业务逻辑；
- `*.controller.ts`：HTTP 接口。

### 4.3 `.env` 和 `.env.example`

- `.env.example` 提交到仓库，用来告诉开发者要配置哪些变量；
- `.env` 包含本机密码和密钥，不能提交；
- 真实 `.env` 已被根目录 `.gitignore` 忽略。

### 4.4 `DatabaseModule` 中运行时连接配置

除了 `drizzle.config.ts`，运行时还需要在 NestJS 中注册数据库：

```ts
DrizzleModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (configService: ConfigService<AppConfig, true>) => ({
    drizzle,
    connection: configService.getOrThrow('DATABASE_URL'),
    schema,
    casing: 'snake_case' as const,
  }),
});
```

职责区别：

```text
drizzle.config.ts
  → 给 drizzle-kit 命令行使用
  → generate / migrate / studio

DatabaseModule
  → 给 NestJS 运行时使用
  → Service 的 @InjectDrizzle() 从这里获得 db 实例
```

两边读取的是同一个 `DATABASE_URL`，但使用目的不同。

## 5. Drizzle Model 怎么写

当前示例文件：`src/demo-notes/demo-note.model.ts`

```ts
export const demoNotes = pgTable(
  'nest_demo_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 100 }).notNull(),
    content: text('content').notNull().default(''),
    isPublished: boolean('is_published').notNull().default(false),
    // 公共列：自动展开 createdAt / updatedAt
    ...timestamps(),
  },
  (table) => [uniqueIndex('ux_nest_demo_notes_title').on(table.title)],
);
```

### 5.1 `pgTable`

`pgTable('nest_demo_notes', {...})` 第一个参数是 PostgreSQL 中的真实表名。

第二个参数是列定义。左侧键名是 TypeScript 属性名，右侧函数第一个参数是数据库列名：

```ts
isPublished: boolean('is_published')
```

对应关系：

```text
TypeScript：demoNote.isPublished
数据库列：is_published
接口 JSON：isPublished
```

### 5.2 常用 PostgreSQL 列类型

本项目常见类型：

| 数据库类型 | Drizzle 写法 | TypeScript 类型 |
| --- | --- | --- |
| UUID | `uuid('id')` | `string` |
| 短文本 | `varchar('title', { length: 100 })` | `string` |
| 长文本 | `text('content')` | `string` |
| 布尔值 | `boolean('is_published')` | `boolean` |
| 整数 | `integer('sort_order')` | `number` |
| JSONB | `jsonb('default_params')` | 泛型推导 |
| 带时区时间 | `timestamp('created_at', { withTimezone: true, mode: 'date' })` | `Date` |
| 数值 | `numeric('amount', { precision: 10, scale: 2 })` | `string`，注意精度 |

其他常用列类型还可以从 `drizzle-orm/pg-core` 导入：

```ts
import {
  bigint,
  date,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  smallint,
} from 'drizzle-orm/pg-core';
```

### 5.3 常用约束方法

| 方法 | 含义 |
| --- | --- |
| `.primaryKey()` | 主键 |
| `.notNull()` | 非空 |
| `.default(...)` | 数据库默认值 |
| `.defaultNow()` | 数据库当前时间 |
| `.defaultRandom()` | 数据库随机 UUID / 随机值 |
| `.unique()` | 单列唯一约束 |
| `.references(...)` | 外键，后续需要时使用 |

### 5.4 `defaultRandom()` 与数据库版本

`uuid('id').defaultRandom()` 生成的迁移 SQL 是：

```sql
DEFAULT gen_random_uuid()
```

现代 PostgreSQL（13+）通常已经内置该函数。如果使用很老的 PostgreSQL 版本，需要确认数据库是否启用 `pgcrypto` 或改用应用侧生成 UUID。

### 5.5 公共时间列与 `$onUpdate`

项目所有表都应包含创建时间和更新时间，因此不要在 10 个 Model 里重复写两遍，而是统一使用：

```ts
// src/database/columns/timestamps.ts
export function timestamps() {
  return {
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),

    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  };
}
```

Model 中使用展开语法：

```ts
import { timestamps } from '../database/columns/timestamps';

export const demoNotes = pgTable('nest_demo_notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 100 }).notNull(),
  ...timestamps(),
});
```

最终数据库列仍然是：

```text
created_at timestamp with time zone not null default now()
updated_at timestamp with time zone not null default now()
```

抽取前后生成的表结构完全一致，所以这是代码复用重构，不需要新增 migration。`timestamps()` 写成函数，是为了每次调用都返回新的列 Builder，避免多个表共享同一份 Builder 实例。

`$onUpdate` 的具体行为如下：

```ts
updatedAt: timestamp('updated_at', {
  withTimezone: true,
  mode: 'date',
})
  .notNull()
  .defaultNow()
  .$onUpdate(() => new Date())
```

`$onUpdate` 不是数据库 trigger，而是 Drizzle 在执行 `update` 时自动附加新时间值。

也就是说：

- 通过 Drizzle 的 `.update()` 会刷新；
- 直接在 psql 写 `UPDATE` 不会自动刷新。

如果业务要求任何 SQL 写入都自动刷新，应该使用数据库 trigger，而不是只依赖 ORM。

### 5.6 唯一索引

```ts
(table) => [uniqueIndex('ux_nest_demo_notes_title').on(table.title)]
```

Service 中先查一次重复是为了给用户更友好的错误，但并发情况下两个请求可能同时查不到。数据库唯一索引才是最终兜底：

```text
请求 A 查重：不存在
请求 B 查重：不存在
请求 A 插入成功
请求 B 插入触发 23505 唯一约束错误
Service 捕获 23505 并转换成 AppError(10002)
```

### 5.7 `$inferSelect` 和 `$inferInsert`

```ts
export type DemoNoteEntity = typeof demoNotes.$inferSelect;
export type NewDemoNote = typeof demoNotes.$inferInsert;
```

区别：

- `$inferSelect`：从数据库查询出来的完整记录类型；
- `$inferInsert`：插入时允许传入的类型，带默认值或不带 `notNull()` 的字段可能是可选的。

这样修改 Model 后，Service 和查询结果的 TypeScript 类型会自动跟着变化。

### 5.8 Schema 聚合出口

`src/database/schema/index.ts`：

```ts
import { demoNotes } from '../../demo-notes/demo-note.model';

export const schema = {
  demoNotes,
} as const;
```

作用有两个：

1. 运行时把完整 Schema 传给 Drizzle，后续使用关系查询时能获得类型；
2. `NodePgDatabase<typeof schema>` 能知道有哪些表。

新增 Model 后要记得在这里聚合。

## 6. NestJS 中如何注入 Drizzle

文件：`src/database/database.module.ts`

```ts
@Global()
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => ({
        drizzle,
        connection: configService.getOrThrow('DATABASE_URL'),
        schema,
        casing: 'snake_case' as const,
      }),
    }),
  ],
  exports: [DrizzleModule],
})
export class DatabaseModule {}
```

Service 使用：

```ts
@Injectable()
export class DemoNoteService {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}
}
```

要点：

- `@Global()` 让 `DatabaseModule` 只需在 `AppModule` 导入一次；
- `@InjectDrizzle()` 是 `@nestjs/drizzle` 提供的注入装饰器；
- 连接池由 Nest/Drizzle 管理，应用退出时会自动关闭；
- 不要在 Service 里 `new Pool(...)`，否则测试和生命周期都不好管理；
- `casing: 'snake_case'` 是全局大小写策略兜底，当前 Model 仍显式写了数据库列名，推荐继续保持显式。

## 7. Drizzle 查询怎么写

`demo-note.service.ts` 中已经包含常用查询。

### 7.1 插入并返回记录

```ts
const [created] = await this.db
  .insert(demoNotes)
  .values({
    title,
    content,
    isPublished: input.isPublished,
  })
  .returning();
```

对应 SQL 近似：

```sql
INSERT INTO nest_demo_notes (title, content, is_published)
VALUES ($1, $2, $3)
RETURNING *;
```

`returning()` 是 PostgreSQL 的优点：插入后直接拿到数据库生成的 `id`、`createdAt`、`updatedAt`，不用再查一次。

### 7.2 查询单条

```ts
const [note] = await this.db
  .select()
  .from(demoNotes)
  .where(eq(demoNotes.id, id))
  .limit(1);
```

对应 SQL 近似：

```sql
SELECT *
FROM nest_demo_notes
WHERE id = $1
LIMIT 1;
```

注意：数据库查询返回数组，即使只查一条也要解构 `[note]`；查不到时是 `undefined`，Service 可以据此抛 `AppError`。

### 7.3 条件查询

```ts
import { and, eq, ne } from 'drizzle-orm';

const condition = and(
  eq(demoNotes.title, title),
  ne(demoNotes.id, id),
);
```

其他常用操作符：

```ts
import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  or,
} from 'drizzle-orm';
```

### 7.4 分页查询

```ts
const filter =
  query.isPublished === undefined
    ? undefined
    : eq(demoNotes.isPublished, query.isPublished);

const totalQuery = this.db
  .select({ total: count() })
  .from(demoNotes)
  .where(filter);

const listQuery = this.db
  .select()
  .from(demoNotes)
  .where(filter)
  .orderBy(desc(demoNotes.createdAt), desc(demoNotes.id))
  .limit(query.size)
  .offset((query.page - 1) * query.size);

const [totalRows, list] = await Promise.all([totalQuery, listQuery]);
```

需要理解的关键点：

- Drizzle 的 `.select().from()...` 先构造查询对象，真正 `await` 时才执行；
- 总数和列表互不依赖，可以 `Promise.all` 并发；
- 排序必须有明确顺序；
- `offset = (page - 1) * size`；
- 返回 `{ total, list }`，与项目分页约定一致。

### 7.5 更新

```ts
const [updated] = await this.db
  .update(demoNotes)
  .set(values)
  .where(eq(demoNotes.id, id))
  .returning();
```

`values` 只放需要修改的字段，不能把 `undefined` 当成明确修改值。

更新记录不存在时：

- `.returning()` 返回空数组；
- Service 抛 `RESOURCE_NOT_FOUND`；
- 全局过滤器返回 404。

### 7.6 删除

```ts
const [deleted] = await this.db
  .delete(demoNotes)
  .where(eq(demoNotes.id, id))
  .returning({ id: demoNotes.id });
```

`returning({ id: demoNotes.id })` 只返回 ID，减少不必要的数据传输。

### 7.7 事务

涉及多个写入必须一起成功/失败时，使用事务：

```ts
return this.db.transaction(async (tx) => {
  const [conversation] = await tx
    .insert(conversations)
    .values({ userId, title: '新会话' })
    .returning();

  await tx.insert(messages).values({
    conversationId: conversation.id,
    role: 'user',
    content,
  });

  return conversation;
});
```

事务里注意：

- 使用回调参数 `tx`，不要使用外层 `this.db`；
- 抛出异常会自动回滚；
- 不要在事务中调用外部 LLM 或长时间网络请求；
- 事务应尽量短。

### 7.8 原生 SQL

必须写原生 SQL 时：

```ts
import { sql } from 'drizzle-orm';

await this.db.execute(sql`SELECT 1`);
```

`sql` 模板会自动绑定参数：

```ts
const title = '用户输入';
await this.db.execute(sql`SELECT * FROM nest_demo_notes WHERE title = ${title}`);
```

不要把用户输入拼进 `sql.raw()`：

```ts
// 错误，存在 SQL 注入风险
await this.db.execute(sql.raw(`SELECT * FROM users WHERE name = '${name}'`));
```

### 7.9 常见 PostgreSQL 错误

当前示例处理了 PostgreSQL 唯一约束错误：

```ts
if (error.code === '23505') {
  // 唯一约束冲突
}
```

Drizzle 有时会包装驱动错误，因此项目中会递归检查 `error.cause`。其他常见 PostgreSQL 错误码：

| 错误码 | 含义 |
| --- | --- |
| `23505` | 唯一约束冲突 |
| `23503` | 外键约束冲突 |
| `23502` | 非空约束冲突 |
| `22P02` | 数据类型格式错误，例如非法 UUID |

不要直接把数据库原始错误返回给前端，应在 Service 中转换成 `AppError`，或者让未知异常进入全局过滤器返回统一 500。

## 8. migration 在本项目的完整工作流

### 8.1 第一次拿到项目

数据库本身不会由 NestJS 应用自动创建，因此第一次需要：

```bash
# 1. 确认本机 PostgreSQL 已启动
pg_isready -h localhost -p 5432

# 2. 如果数据库不存在，创建一次
createdb -h localhost -p 5432 -U "$USER" sprig_ai

cd backend-nest

# 3. 配置连接串
cp .env.example .env
# 修改 .env 中的 DATABASE_URL

# 4. 执行已有迁移
pnpm db:migrate

# 5. 启动服务
pnpm start:dev
```

`pnpm db:migrate` 会自动：

1. 读取 `drizzle.config.ts`；
2. 读取 `src/database/migrations/meta/_journal.json`；
3. 检查 `drizzle.__drizzle_migrations`；
4. 应用尚未执行的 SQL；
5. 写入迁移记录。

在当前 PostgreSQL 迁移器实现中，本批待执行的迁移 SQL 会放在事务中执行；任意一条 SQL 失败会回滚本批变更，也不会写入对应的迁移历史记录。因此生产迁移仍应保证 SQL 本身可审查、可重试。

### 8.2 修改表结构

例如给 `nest_demo_notes` 增加 `summary` 字段：

第一步，修改 `demo-note.model.ts`：

```ts
summary: text('summary').notNull().default(''),
```

第二步，生成迁移：

```bash
cd backend-nest
pnpm db:generate --name add_summary_to_demo_notes
```

会生成类似：

```text
src/database/migrations/
├─ 0001_add_summary_to_demo_notes.sql
└─ meta/
   ├─ 0001_snapshot.json
   └─ _journal.json  # 更新，增加一条 journal
```

第三步，打开新的 SQL 文件，人工检查：

```sql
ALTER TABLE "nest_demo_notes" ADD COLUMN "summary" text DEFAULT '' NOT NULL;
```

确认没有误删、误改索引、错误类型或不必要的表。

第四步，执行：

```bash
pnpm db:migrate
```

第五步，把以下内容一起提交代码仓库：

- Model 修改；
- 新迁移 SQL；
- `meta/_journal.json`；
- 新生成的 snapshot；
- 相关业务代码和测试。

### 8.3 为什么不能只改 Model、不执行迁移

Drizzle Model 只是 TypeScript 代码，它不会自动改变真实 PostgreSQL 表结构。

只改 Model 的结果：

```text
代码里有 summary
数据库里没有 summary
查询时报 column "summary" does not exist
```

### 8.4 为什么不能直接手动改生产数据库

手工改表的问题：

- 无法知道生产是否和迁移文件一致；
- 新环境无法复现；
- 下一次 `drizzle-kit generate` 可能生成错误差异；
- 团队成员无法审查变更；
- 回滚和事故排查困难。

正确原则：

> 表结构变化必须有迁移文件，代码和迁移一起评审，再通过 `migrate` 应用到环境。

### 8.5 已执行过的迁移不要手工修改

如果 `0000_create_nest_demo_notes.sql` 已经执行，迁移表里会记录它的 hash。你再去改这个文件，会出现：

- 本地数据库已经执行过旧版本；
- 新环境会执行新版本；
- 本地和新环境的表结构不一致；
- 迁移历史里的 hash 与实际文件不一致。

如果需要修改，应该：

1. 保持旧迁移不动；
2. 新增一个迁移记录变化；
3. 通过 `pnpm db:generate` 或 `pnpm db:generate --custom` 创建新文件。

### 8.6 Drizzle 没有自动 down 迁移

Drizzle Kit 主要采用“向前迁移”的思路，当前生成的 `0000` 文件只有 `CREATE TABLE`，没有自动生成 `DROP TABLE` 的 down 脚本。

这与 Alembic 可以生成 `downgrade` 不同。Drizzle 常见处理方式：

- 需要修复时新增一个向前迁移；
- 复杂回滚手工写 SQL 并评审；
- 生产环境优先“向前修复”，而不是依赖自动回滚；
- 执行删除列、改类型等高风险迁移前先备份。

### 8.7 重命名字段要小心

把 `title` 改名为 `name` 时，生成器可能把它识别成：

```sql
ALTER TABLE ... DROP COLUMN title;
ALTER TABLE ... ADD COLUMN name ...;
```

这会导致原数据丢失。出现重命名需求时：

1. 查看生成的 SQL；
2. 确认是否符合预期；
3. 必要时使用自定义迁移写 `ALTER TABLE ... RENAME COLUMN`；
4. 或者使用“新增字段 → 回填数据 → 切换代码 → 删除旧字段”的渐进式方案。

### 8.8 生产环境推荐发布顺序

```text
1. 在开发环境修改 Model
2. pnpm db:generate 生成迁移
3. 人工审查 SQL
4. 在本地测试库执行 pnpm db:migrate
5. 提交 PR，代码审查同时审查 SQL
6. 部署流程先运行一次 pnpm db:migrate
7. 应用启动
8. 检查健康接口和关键业务
```

注意事项：

- 迁移任务只运行一次，不要让每个应用实例启动时都同时执行；
- 生产迁移账号和普通应用账号最好权限分离；
- 高风险变更先备份；
- 不要在没有验证的情况下使用 `push --force` 或 `drop`。

### 8.9 向后兼容的渐进式迁移

如果应用正在运行，不能先删字段再发布新代码，否则旧代码会报错。

更安全的步骤：

```text
阶段 1：新增 nullable 字段
  → 发布迁移
  → 老代码和新代码都能运行

阶段 2：新代码开始写新字段，旧字段继续保留
  → 发布代码

阶段 3：回填历史数据
  → 执行数据迁移或后台任务

阶段 4：确认所有流量都使用新字段
  → 再设置 NOT NULL / 删除旧字段
```

这比一次性修改多个不兼容字段安全得多。

### 8.10 schema migration 与 seed 的区别

| 类型 | 作用 | 示例 | 是否每次部署执行 |
| --- | --- | --- | --- |
| Schema migration | 改表结构 | `CREATE TABLE`、`ADD COLUMN` | 是，但只执行未执行过的 |
| Data migration | 改历史数据 | 回填 `status`、拆分字段 | 视发布计划，通常单独执行 |
| Seed | 初始化基础数据 | 内置性格模板、系统默认配置 | 单独命令，必须幂等 |

不要把大量业务种子数据写进每个表结构迁移，否则后续测试、清理和重复执行都会很麻烦。

## 9. `drizzle-kit` 常用命令

当前项目 `package.json` 已配置：

```json
"db:generate": "drizzle-kit generate",
"db:migrate": "drizzle-kit migrate",
"db:studio": "drizzle-kit studio"
```

### 9.1 `generate`

```bash
pnpm db:generate
```

作用：

- 读取 `drizzle.config.ts` 中 schema 数组显式列出的 Model；
- 和 `meta/` 中的历史快照比较；
- 生成新的 SQL 迁移和 snapshot；
- 不连接数据库执行 SQL。

注意：`generate` 不连接数据库执行 SQL，但本项目的 `drizzle.config.ts` 仍会检查 `DATABASE_URL` 是否存在，因此 `.env` 仍需先配置；这里只是不会实际建立数据库查询来生成 DDL。

什么时候用：

- 修改了 Model；
- 新增了表、列、索引、外键；
- 需要准备一个可提交、可审查的迁移文件。

### 9.2 `migrate`

```bash
pnpm db:migrate
```

作用：

- 连接 `DATABASE_URL`；
- 执行尚未执行的迁移；
- 更新 `drizzle.__drizzle_migrations`。

什么时候用：

- 首次初始化数据库结构；
- 拉取同事新增的迁移后；
- 部署新版本前；
- 本地验证迁移是否正确。

### 9.3 `check`

```bash
pnpm exec drizzle-kit check
```

作用：检查迁移目录快照和 journal 是否存在明显不一致。

适合放在 CI 或提交前检查。

### 9.4 `studio`

```bash
pnpm db:studio
```

作用：打开 Drizzle Studio 数据查看界面，用来查看表和数据。它不是迁移工具。

### 9.5 `push`

```bash
pnpm exec drizzle-kit push
```

作用：直接把当前 Model 与数据库真实结构对齐，不生成可审查的版本化迁移文件。

适合：

- 个人临时原型；
- 本地一次性实验；
- 还没有进入团队协作或生产阶段的项目。

不适合：

- 多人协作；
- 测试/预发布/生产环境；
- 需要审计、回滚或可复现部署的项目。

本项目作为长期项目，正式流程应使用 `generate + migrate`，不要用 `push` 替代迁移。

### 9.6 `introspect` / `pull`

```bash
pnpm exec drizzle-kit introspect
```

作用：根据现有数据库反向生成 TypeScript Model，常用于“数据库已经存在，想迁移到 Drizzle”的场景。

本项目是代码优先（Model 优先），而且还要和 Alembic 共存，不建议随意对整个数据库执行 introspect 后直接生成新迁移。

### 9.7 自定义迁移

如果需要写数据回填或复杂 DDL：

```bash
pnpm db:generate --custom --name backfill_demo_note_content
```

会生成一个空白 SQL 文件，由开发者手工填写。填写后仍然通过 `pnpm db:migrate` 执行。

## 10. 当前项目实际生成的迁移和数据库结构

当前第一份迁移：

```text
backend-nest/src/database/migrations/0000_create_nest_demo_notes.sql
```

内容：

```sql
CREATE TABLE "nest_demo_notes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "title" varchar(100) NOT NULL,
  "content" text DEFAULT '' NOT NULL,
  "is_published" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX "ux_nest_demo_notes_title"
  ON "nest_demo_notes" USING btree ("title");
```

执行 `pnpm db:migrate` 后，PostgreSQL 中会存在：

```text
public.nest_demo_notes           业务示例表
drizzle.__drizzle_migrations      Drizzle 迁移历史表
```

其中 `__drizzle_migrations` 当前会有一条记录：

```text
id = 1
hash = 0000 迁移 SQL 的 SHA-256
created_at = journal 中的迁移时间戳
```

这张迁移历史表由 Drizzle 自动创建和管理，不要手工修改。

## 11. 新人常见问题

### Q1：`generate` 后为什么数据库没变化？

正常。`generate` 只生成文件，不执行 SQL。需要再运行：

```bash
pnpm db:migrate
```

### Q2：为什么执行 `migrate` 后什么都没发生？

可能有两个原因：

1. 已经执行过，`drizzle.__drizzle_migrations` 有记录，Drizzle 会跳过；
2. 没有新迁移文件。

使用 `pnpm db:generate` 后确认是否生成了新的 SQL。

### Q3：改了 Model，但 `db:generate` 显示 No schema changes？

重点检查：

- 文件是否已加入 `drizzle.config.ts` 的 schema 数组；
- Model 是否使用了 `pgTable`；
- Model 是否在 `src/database/schema/index.ts` 聚合；
- 是否有语法错误导致文件没有被扫描；
- 是否数据库已经手工改过但快照没有变化。

### Q4：`DATABASE_URL` 报连接失败？

检查：

```bash
pg_isready -h localhost -p 5432
```

以及 `.env` 中：

- 用户名；
- 密码；
- 端口；
- 数据库名；
- 是否误写成 `postgresql+asyncpg://`。

### Q5：可以在应用启动时自动执行 migrate 吗？

技术上可以，但不推荐生产环境每个实例启动时执行。更推荐：

- 开发环境手动执行 `pnpm db:migrate`；
- 测试/生产使用单独的发布步骤执行；
- 只有一个迁移任务执行成功后，再启动应用实例。

### Q6：数据库已经有表，直接让 Drizzle 生成会怎样？

Drizzle Kit 会根据本地 `meta/` 快照和 Model 生成迁移，不会自动知道所有外部手工改动。数据库结构漂移时，应该先确认数据库真实状态，再决定是生成迁移、手工修复还是使用 `introspect`。

### Q7：迁移文件可以放在 `.gitignore` 吗？

不可以。迁移 SQL、`meta/_journal.json`、snapshot 文件都是项目源代码的一部分，必须提交。

### Q8：数据库备份算 migration 吗？

不算。备份是灾备和恢复手段；migration 是可重复、可审计的结构升级过程。两者不能互相替代。

## 12. 本项目建议的开发顺序

以后新增一个正式模块（例如 `user`、`llm-config`），使用以下顺序：

```text
1. 写 xxx.model.ts
2. 在 database/schema/index.ts 聚合
3. pnpm db:generate --name create_xxx
4. 查看 / 审查生成的 SQL
5. pnpm db:migrate
6. 写 xxx.schema.ts（Zod 入参）
7. 写 xxx.service.ts（业务与 Drizzle 查询）
8. 写 xxx.controller.ts（HTTP 路由）
9. 写 xxx.module.ts 并在 AppModule 导入
10. 写测试
11. 更新文档
12. 运行所有检查并提交
```

对应检查命令：

```bash
cd backend-nest
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
pnpm build
pnpm exec drizzle-kit check
```

## 13. 最重要的规则总结

1. **Model 改的是代码，migrate 改的是真实数据库。**
2. **`generate` 生成审查文件，`migrate` 才执行 SQL。**
3. **已执行的迁移文件不能修改，新的变化生成新迁移。**
4. **Model、迁移 SQL、meta 快照必须一起提交。**
5. **Service 不负责建表，应用启动不应依赖自动同步表结构。**
6. **唯一约束和服务查重要同时存在，数据库约束是最终保障。**
7. **迁移执行前看 SQL，生产高风险变更先备份。**
8. **文件名必须符合 `*.model.ts`，并聚合到 `database/schema/index.ts`。**
9. **Alembic 和 Drizzle 是两套迁移历史，过渡期不要让两者同时管理同一张正式业务表。**

## 14. 速查命令

```bash
cd backend-nest

# 首次拉取项目，应用已有迁移
pnpm db:migrate

# 修改 Model 后生成新迁移
pnpm db:generate --name describe_my_change

# 人工检查生成文件后执行
pnpm db:migrate

# 检查迁移元数据
pnpm exec drizzle-kit check

# 打开数据库查看界面
pnpm db:studio

# 查看数据库连接是否正常
pg_isready -h localhost -p 5432

# 运行项目检查
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
```
