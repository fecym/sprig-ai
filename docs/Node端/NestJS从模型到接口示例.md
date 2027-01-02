# NestJS 从模型到接口示例

> 本示例模块位于 `backend-nest/src/demo-notes/`，只用于学习，不是正式业务。它使用的表是 `nest_demo_notes`，不会和现有
> FastAPI 的 `demo_notes` 表冲突。

## 1. 示例目标

走通一条最基础、最标准的 NestJS 开发链路：

```text
PostgreSQL 表
  → Drizzle Model
  → database/schema 聚合
  → Drizzle 迁移
  → Zod 请求 Schema
  → Service 业务逻辑
  → Controller HTTP 接口
  → 统一响应与异常
  → 必要的接口冒烟 / E2E 测试
```

实现以下接口：

| 方法       | 地址                                                   | 作用     |
|----------|------------------------------------------------------|--------|
| `POST`   | `/api/v1/demo/notes`                                 | 创建示例记录 |
| `GET`    | `/api/v1/demo/notes?page=1&size=20&isPublished=true` | 分页查询   |
| `GET`    | `/api/v1/demo/notes/:id`                             | 查询详情   |
| `PATCH`  | `/api/v1/demo/notes/:id`                             | 部分更新   |
| `DELETE` | `/api/v1/demo/notes/:id`                             | 删除记录   |

## 2. 文件地图

```text
backend-nest/src/
├─ demo-notes/
│  ├─ demo-note.model.ts       ① 数据库表定义
│  ├─ demo-note.schema.ts      ② Zod 请求 Schema
│  ├─ demo-note.service.ts     ③ 业务逻辑与数据库操作
│  ├─ demo-note.controller.ts  ④ HTTP 接口
│  └─ demo-notes.module.ts     ⑤ 模块组装
├─ database/
│  ├─ columns/timestamps.ts   公共时间列（createdAt / updatedAt）
│  ├─ schema/index.ts          Model 聚合出口
│  └─ migrations/
│     ├─ 0000_create_nest_demo_notes.sql  已生成的迁移
│     └─ meta/                             Drizzle Kit 元数据
└─ app.module.ts               导入 DemoNotesModule
```

## 3. ① Model：定义数据库表

文件：`src/demo-notes/demo-note.model.ts`

核心内容：

```ts
import { timestamps } from '../database/columns/timestamps';

export const demoNotes = pgTable(
  'nest_demo_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', {length: 100}).notNull(),
    content: text('content').notNull().default(''),
    isPublished: boolean('is_published').notNull().default(false),
    // 所有表统一使用公共时间列，自动得到 createdAt / updatedAt
    ...timestamps(),
  },
  (table) => [uniqueIndex('ux_nest_demo_notes_title').on(table.title)],
);
```

需要理解的点：

- `pgTable` 第一个参数是数据库真实表名；
- 第二个参数中，左侧 `isPublished` 是 TypeScript 属性，右侧 `'is_published'` 是数据库列名；
- `defaultRandom()` 让 PostgreSQL 生成 UUID 主键；
- `...timestamps()` 统一展开 `created_at` 和 `updated_at`，避免每个 Model 重复声明；
- `timestamps()` 内部的 `$onUpdate` 在 Drizzle 执行 update 时自动刷新 `updatedAt`；
- 唯一索引 `ux_nest_demo_notes_title` 是并发写入时的最终查重保障；
- `$inferSelect`、`$inferInsert` 自动推导数据库记录类型，不需要手写重复 interface。

然后在 `src/database/schema/index.ts` 聚合：

```ts
import {demoNotes} from '../../demo-notes/demo-note.model';

export const schema = {
  demoNotes,
} as const;
```

Drizzle 运行时和 `NodePgDatabase<typeof schema>` 都从这里获得完整 Schema 类型。

## 4. 迁移：让 PostgreSQL 真正有表

`drizzle.config.ts` 配置了：

```ts
schema: ['./src/demo-notes/demo-note.model.ts'],
  out
:
'./src/database/migrations',
```

当前已经生成迁移：

```text
src/database/migrations/0000_create_nest_demo_notes.sql
```

核心 SQL：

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

首次拉取项目后执行：

```bash
cd backend-nest
pnpm install
cp .env.example .env
# 编辑 .env，将 DATABASE_URL 改成自己的本机 PostgreSQL

pnpm db:migrate
```

以后修改 Model 的流程：

```bash
pnpm db:generate   # 生成新的迁移 SQL
# 人工检查 SQL
pnpm db:migrate    # 应用到数据库
```

不要手工修改已应用的旧迁移，应该新增一个迁移。

## 5. ② Schema：定义 HTTP 入参

文件：`src/demo-notes/demo-note.schema.ts`

创建 Schema：

```ts
export const createDemoNoteSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    content: z.string().max(5000).default(''),
    isPublished: z.boolean().default(false),
  })
  .strict();
```

更新 Schema：

```ts
export const updateDemoNoteSchema = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    content: z.string().max(5000).optional(),
    isPublished: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.content !== undefined ||
      value.isPublished !== undefined,
    {message: '至少提供一个需要更新的字段'},
  );
```

分页 Schema：

```ts
export const listDemoNotesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
  isPublished: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
```

为什么用 `z.coerce` 和 `transform`：

- URL query 中的 `page=2` 本质是字符串，需要转成数字；
- 浏览器/HTTP 没有原生布尔 query 类型，`isPublished=true` 需要显式转换；
- 转换后的类型通过 `z.infer` 自动传给 Controller 和 Service。

## 6. ③ Service：写业务逻辑

文件：`src/demo-notes/demo-note.service.ts`

### 6.1 注入数据库

```ts
@Injectable()
export class DemoNoteService {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
  ) {
  }
}
```

`@InjectDrizzle()` 注入的是 `DatabaseModule` 全局注册的 Drizzle 实例。Service 不创建连接池，也不持有数据库密码。

### 6.2 分页查询

```ts
async
list(query
:
ListDemoNotesQuery
):
Promise < DemoNoteListResult > {
  const filter =
    query.isPublished === undefined
      ? undefined
      : eq(demoNotes.isPublished, query.isPublished);
  
  const totalQuery = this.db
    .select({total: count()})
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
  
  return {
    total: totalRows[0]?.total ?? 0,
    list,
  };
}
```

要点：

- 总数和列表互不依赖，使用 `Promise.all` 并发查询；
- 排序使用 `createdAt desc + id desc`，避免同一毫秒内排序不稳定；
- 返回结构固定为 `{ total, list }`，符合项目分页约定；
- Controller 不直接调用 Drizzle。

### 6.3 业务异常

查不到记录：

```ts
if (!note) {
  throw new AppError({
    code: ErrorCode.RESOURCE_NOT_FOUND,
    message: '示例记录不存在',
  });
}
```

标题重复：

```ts
if (existing) {
  throw new AppError({
    code: ErrorCode.RESOURCE_ALREADY_EXISTS,
    message: '同名示例记录已存在',
  });
}
```

注意这里复用了通用业务码，而不是创建一个 `DEMO_NOTE_TITLE_EXISTS` 专属码。只有真正稳定且通用的领域错误才值得新增状态码。

### 6.4 数据库唯一约束兜底

Service 先查重，可以减少大多数重复写入；但并发请求仍可能同时通过查重。因此 Model 还有唯一索引，并捕获 PostgreSQL `23505`：

```ts
try {
  return await this.db.insert(demoNotes).values({...}).returning();
} catch (error) {
  if (isPostgresUniqueViolation(error)) {
    throw this.createDuplicateTitleError();
  }
  throw error;
}
```

这样最终返回给前端的仍然是统一业务错误，而不是把 PostgreSQL 原生异常暴露成 500。

### 6.5 兜底校验

Controller 已经有 Zod，Service 仍保留 `normalizeTitle`、`normalizeContent`：

- HTTP 请求一定经过 Zod；
- 其他 Service 直接调用 `DemoNoteService.create(...)` 时不会经过 HTTP Pipe；
- 所以核心业务不变量在 Service 中保留一份，属于合理的防御性设计。

## 7. ④ Controller：暴露接口

文件：`src/demo-notes/demo-note.controller.ts`

```ts
@ApiTags('demo')
@Controller('demo/notes')
export class DemoNoteController {
  constructor(private readonly demoNoteService: DemoNoteService) {
  }
  
  @Post()
  create(
    @Body({schema: createDemoNoteSchema})
      input: CreateDemoNoteInput,
  ) {
    return this.demoNoteService.create(input);
  }
  
  @Get()
  list(
    @Query({schema: listDemoNotesQuerySchema})
      query: ListDemoNotesQuery,
  ) {
    return this.demoNoteService.list(query);
  }
  
  @Get(':id')
  getById(
    @Param({schema: demoNoteParamsSchema})
      params: DemoNoteParams,
  ) {
    return this.demoNoteService.getById(params.id);
  }
}
```

Controller 很薄，因为它不应该知道 SQL、事务和错误响应怎么写。

## 8. ⑤ Module：组装模块

文件：`src/demo-notes/demo-notes.module.ts`

```ts
@Module({
  controllers: [DemoNoteController],
  providers: [DemoNoteService],
})
export class DemoNotesModule {
}
```

再在 `AppModule` 的 `imports` 中加入：

```ts
imports: [
  ConfigModule.forRoot(...),
  LoggerModule.forRootAsync(...),
  DatabaseModule,
  DemoNotesModule,
  HealthModule,
],
```

新手常见错误：只创建了文件但没有注册 Module；或者注册了 Controller 却忘了注册 Service。

Module 的 `imports`、`providers`、`exports`、`controllers`、全局 `JwtAuthGuard` 与 `@CurrentUser()` 的完整链路见 [NestJS 模块与全局鉴权说明](NestJS模块与全局鉴权说明.md)。

## 9. 接口实际效果

### 9.1 创建

```bash
curl -X POST http://127.0.0.1:3000/api/v1/demo/notes \
  -H 'Content-Type: application/json' \
  -d '{"title":"第一条示例记录","content":"学习 NestJS"}'
```

成功返回 HTTP 201：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "id": "7f78b4f8-ee33-4aa9-9be9-403346182e5a",
    "title": "第一条示例记录",
    "content": "学习 NestJS",
    "isPublished": false,
    "createdAt": "2026-12-27T12:00:00.000Z",
    "updatedAt": "2026-12-27T12:00:00.000Z"
  }
}
```

### 9.2 分页列表

```bash
curl 'http://127.0.0.1:3000/api/v1/demo/notes?page=1&size=10&isPublished=false'
```

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "total": 1,
    "list": [
      {
        "id": "7f78b4f8-ee33-4aa9-9be9-403346182e5a",
        "title": "第一条示例记录",
        "content": "学习 NestJS",
        "isPublished": false,
        "createdAt": "2026-12-27T12:00:00.000Z",
        "updatedAt": "2026-12-27T12:00:00.000Z"
      }
    ]
  }
}
```

### 9.3 更新

```bash
curl -X PATCH http://127.0.0.1:3000/api/v1/demo/notes/{id} \
  -H 'Content-Type: application/json' \
  -d '{"isPublished":true,"content":"更新后的内容"}'
```

### 9.4 查不到

```json
{
  "code": 10001,
  "message": "示例记录不存在",
  "data": null
}
```

HTTP 状态为 404。

### 9.5 参数校验失败

例如标题为空，或者更新时传入 `{}`，HTTP 状态为 422：

```json
{
  "code": 10000,
  "message": "请求参数校验失败",
  "data": [
    {
      "field": "title",
      "message": "标题不能为空"
    }
  ]
}
```

### 9.6 Swagger

启动后打开：

```text
http://127.0.0.1:3000/docs
```

在 `demo` 分组中可以直接调试以上接口。

## 10. 这个示例怎么复制成正式模块

假设以后开发 `llm-config`：

1. 复制 `demo-notes` 的结构，改名成 `llm-config`；
2. 把 `demo-note.model.ts` 改成 `llm-config.model.ts`，定义真实表；
3. 在 `database/schema/index.ts` 聚合；
4. 生成并检查迁移；
5. 把 `demo-note.schema.ts` 改成 LLM 配置的 Zod Schema；
6. 把 `demo-note.service.ts` 改成真实业务和错误码；
7. 把 `demo-note.controller.ts` 改成真实路径，例如 `llm-configs`；
8. 新建 `llm-config.module.ts` 并导入 `AppModule`；
9. 只对关键链路补少量测试，普通示例通过接口 E2E 或手工冒烟验证；
10. 更新接口文档。

## 11. 示例测试

```bash
cd backend-nest
pnpm test
pnpm test:e2e
```

当前测试策略：

- 项目级单元测试只保留启动配置、密码哈希、AuthService 和 JWT 校验等高风险逻辑；
- 教学示例通过 E2E 和真实接口冒烟验证，不再为每个 Schema / Service 写 mock 单测；
- 模块生成器默认不生成测试文件，需要时使用 `pnpm generate:module user --with-test`。

普通测试使用 mock，不要求本机 PostgreSQL 必须启动；实际操作示例接口前需要先执行 `pnpm db:migrate`。
