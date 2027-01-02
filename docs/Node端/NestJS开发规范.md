# NestJS 开发规范

> 适用于 `backend-nest/`。目标不是把 NestJS 讲成一套庞大理论，而是让第一次写 NestJS 的人知道：文件放哪里、每一层干什么、什么能写、什么不能写、写完怎么检查。

## 1. 先理解 NestJS 的几个核心角色

| 名称          | 在项目中的职责                                   | 本项目对应位置                   |
|-------------|-------------------------------------------|---------------------------|
| Module      | 组装 Controller 和 Service，声明 `imports/providers/exports`，划定依赖注入边界 | 各功能 `*.module.ts` |
| Controller  | 接收 HTTP 请求、读取参数、调用 Service                | `demo-note.controller.ts` |
| Service     | 写业务规则、数据库查询、事务和异常                         | `demo-note.service.ts`    |
| Model       | 定义 Drizzle 数据库表、约束和推断类型                   | `demo-note.model.ts`      |
| Schema      | 用 Zod 定义接口入参格式和类型转换，承担 DTO 职责               | `demo-note.schema.ts`     |
| Pipe        | 在进入 Controller 前校验/转换参数，本项目已全局配置 Zod Pipe | `common/validation/`      |
| Guard       | 登录与权限校验；当前 `JwtAuthGuard` 通过 `APP_GUARD` 全局生效 | `auth/auth.guard.ts` |
| Interceptor | 在 Controller 前后处理响应，本项目负责统一响应包装           | `common/interceptors/`    |
| Filter      | 捕获异常并输出统一错误结构                             | `common/filters/`         |
| Provider    | 可被依赖注入的对象统称，Service 就是一种 Provider         | 各模块 `providers`           |

一次请求的大致方向是：

```text
Pino 日志
  → Guard（如果有登录校验）
  → Zod Pipe 校验
  → Controller
  → Service
  → Drizzle Model
  → PostgreSQL
  → ResponseInterceptor 包装成功响应

任何一层抛错
  → GlobalExceptionFilter 统一转换错误响应
```

Module 的四个字段、Provider 可见性、全局 `APP_GUARD` 以及 `@CurrentUser()` 读取 `request.user` 的完整链路，见 [NestJS 模块与全局鉴权说明](NestJS模块与全局鉴权说明.md)。

## 2. 目录与命名规范

### 2.1 文件命名

统一使用小写 kebab-case：

```text
src/demo-notes/
├─ demo-note.model.ts       数据库表定义
├─ demo-note.schema.ts      Zod 入参 Schema 与类型
├─ demo-note.service.ts     业务逻辑
├─ demo-note.controller.ts  HTTP 接口
└─ demo-notes.module.ts     模块组装
```

约定：

- 表/资源文件用单数：`demo-note.*.ts`；
- Module 用复数功能名：`demo-notes.module.ts`；
- 只有关键逻辑需要测试时，测试文件与源文件同名并以 `.spec.ts` 结尾；不默认给每个模块创建测试；
- E2E 测试放在 `test/*.e2e-spec.ts`；
- 不要用 `index.ts` 藏业务实现，统一出口只用于聚合，例如 `database/schema/index.ts`。

### 2.2 代码命名

| 对象           | 规范               | 示例                                 |
|--------------|------------------|------------------------------------|
| 类、接口、类型      | PascalCase       | `DemoNoteService`、`DemoNoteEntity` |
| 变量、方法、参数     | camelCase        | `normalizedTitle`、`getById`        |
| 常量           | UPPER_SNAKE_CASE | `MAX_PAGE_SIZE`                    |
| 文件名          | kebab-case       | `demo-note.service.ts`             |
| 数据库表、列       | snake_case       | `nest_demo_notes`、`is_published`   |
| HTTP JSON 字段 | camelCase        | `isPublished`、`createdAt`          |
| 环境变量         | UPPER_SNAKE_CASE | `DATABASE_URL`                     |
| 业务状态码        | UPPER_SNAKE_CASE | `RESOURCE_NOT_FOUND`               |

### 2.3 前后端与数据库的命名关系

Python FastAPI 后端代码内部使用 snake_case；NestJS 是 TypeScript 项目，**TypeScript 代码内部使用 camelCase 是语言和框架社区标准
**。本项目统一为：

```text
数据库列：is_published、created_at、updated_at
TypeScript 属性：isPublished、createdAt、updatedAt
HTTP JSON：isPublished、createdAt、updatedAt
```

因此：

- Drizzle Model 的 TypeScript 键用 camelCase；
- 数据库列名显式写成 snake_case；
- API 直接返回 camelCase，前端不需要做下划线转换；
- 不要把 TypeScript 变量强行写成下划线风格，否则会和 Nest 装饰器、Drizzle 类型生成和社区示例不一致。

## 3. 分层职责与边界

### 3.1 Controller 只处理 HTTP

Controller 应该只做：

- `@Get`、`@Post` 等路由声明；
- 用 `@Body({ schema })`、`@Query({ schema })`、`@Param({ schema })` 声明入参校验；
- 调用 Service；
- 添加 Swagger 注解。

不要在 Controller 中：

- 写 SQL 或 Drizzle 查询；
- 拼 `{ code, message, data }`，统一响应由 Interceptor 做；
- 写 `try/catch` 拼错误 JSON，统一异常由 Filter 做；
- 直接返回 `res.status(...).json(...)`，除非明确使用 `@SkipResponseWrap()` 实现 SSE 或文件下载；
- 写“标题是否重复”等业务规则。

### 3.2 Service 写业务规则

Service 负责：

- 业务规则和兜底校验；
- 数据库查询、写入、事务；
- 调用其他 Service；
- 抛出 `AppError` 表达可预期业务失败；
- 编排多个步骤，例如“检查重复 → 写入数据库 → 返回记录”。

Service 不负责：

- 读取 HTTP Request/Response；
- 依赖 `@Body`、`@Query` 等 HTTP 装饰器；
- 决定 HTTP 状态码；
- 直接拼统一响应结构。

### 3.3 Model 只定义数据库结构

`*.model.ts` 只定义：

- `pgTable` 表名、列、类型、默认值；
- 索引、唯一约束、外键；
- `$inferSelect` / `$inferInsert` 类型。

不要放 Service、Controller、业务判断或 HTTP Schema。所有 Model 还要在 `src/database/schema/index.ts` 聚合一次，供 Drizzle
运行时和类型推断使用。

### 3.4 Schema 只定义 HTTP 入参

`*.schema.ts` 使用 Zod 定义请求格式：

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

通过 `z.infer<typeof schema>` 得到 Controller 参数类型，不再同时维护 interface 和 class-validator DTO。

### 3.5 使用 Zod 后还需要 DTO 吗

DTO 的全称是 Data Transfer Object，中文通常叫“数据传输对象”。它描述的是**职责**，不是某个特定库或固定写法：

```text
HTTP 请求 JSON
  → DTO / Schema 负责描述字段和校验规则
  → Controller 接收转换后的强类型对象
  → Service 使用该对象
```

NestJS 官方示例通常使用 class 写 DTO，再搭配 `class-validator`：

```ts
// 传统 NestJS 写法（本项目不采用）
export class CreateUserDto {
  @IsString()
  username: string;
}
```

本项目使用 Zod 作为 DTO 的定义和校验方式：

```ts
export const createDemoNoteSchema = z.object({
  title: z.string().trim().min(1).max(100),
  content: z.string().max(5000).default(''),
  isPublished: z.boolean().default(false),
});

export type CreateDemoNoteInput = z.infer<typeof createDemoNoteSchema>;
```

对应关系：

| 传统写法 | 本项目写法 |
| --- | --- |
| `CreateUserDto` class | `createUserSchema` Zod 对象 |
| class-validator 装饰器 | Zod 链式校验规则 |
| TypeScript class 类型 | `z.infer<typeof createUserSchema>` |
| `ValidationPipe` + DTO | 全局 `StandardSchemaValidationPipe` + `@Body({ schema })` |
| Swagger 自动根据 class 生成请求文档 | 暂时手写 `@ApiBody` / response example，后续可接 Zod OpenAPI 插件 |

结论：

- **概念上仍然有 DTO**：`CreateDemoNoteInput` 就是本项目的请求 DTO 类型；
- **代码上不再创建 `dto/*.dto.ts` class**，避免同一份规则用 Zod 和 class-validator 写两遍；
- 我们把 API 契约统一命名为 `*.schema.ts`，它同时承担“校验 + DTO 类型”的职责；
- 响应侧当前直接返回业务数据，由 Interceptor 包装。后续如果响应很复杂或包含敏感字段，应增加输出映射 / presenter，不能把数据库整行原样返回，例如用户密码哈希、LLM API Key 密文；
- Zod 不会像 class DTO 装饰器那样自动生成全部 Swagger 模型，所以当前 Swagger 响应示例在 Controller 中手写，未来可统一增加 Zod → OpenAPI 生成方案。

### 3.6 为什么没有 Repository / Ports

当前项目的业务链路固定为：

```text
Controller -> Service -> Drizzle Model -> PostgreSQL
```

没有多存储实现，也没有复杂的领域模型，增加 `ports/`、`repository/`、`domain/`
只会让新手在多个文件之间来回跳转。只有未来真的需要替换存储实现、接入多个数据源或隔离复杂领域逻辑时，才增加抽象层。

## 4. 一个标准功能模块的开发顺序

以后开发用户、LLM 配置、会话等模块，都按下面的顺序：

0. 使用 `pnpm generate:module <resource>` 生成符合项目规则的初始骨架；
1. 在模块目录创建 `xxx.model.ts`，定义表结构和唯一约束；
2. 在 `src/database/schema/index.ts` 聚合导出该 Model；
3. 执行 `pnpm db:generate` 生成迁移；
4. 打开生成的 SQL，检查表名、列类型、索引和默认值；
5. 执行 `pnpm db:migrate` 应用迁移；
6. 创建 `xxx.schema.ts`，定义创建、更新、查询、路径参数 Schema；
7. 创建 `xxx.service.ts`，注入 Drizzle，写业务逻辑和 `AppError`；
8. 创建 `xxx.controller.ts`，声明路由、Zod 校验并调用 Service；
9. 创建 `xxx.module.ts`，注册 `controllers` 和 `providers`；
10. 在 `AppModule` 中导入新模块；
11. 写 Schema 单测、Service 单测和必要的 E2E 测试；
12. 执行 `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm test:e2e`、`pnpm build`。

### 4.1 Nest CLI 快捷指令

Nest 自带 CLI，本项目通过 pnpm 使用：

```bash
cd backend-nest

# 生成模块（文件名和类名会自动按 Nest 规范生成）
pnpm exec nest g module user

# 生成 Controller / Service，不自动生成测试文件
pnpm exec nest g controller user --no-spec
pnpm exec nest g service user --no-spec

# 生成完整 REST CRUD 资源
pnpm exec nest g resource user --no-spec --no-interactive

# 只预览，不真正写文件
pnpm exec nest g resource user --no-spec --dry-run
```

`g` 是 `generate` 的别名，常用简写：

```text
nest g mo user      生成模块
nest g co user      生成 Controller
nest g s user       生成 Service
nest g res user     生成 REST CRUD 资源
```

注意：

- `nest g resource` 会生成 `dto/`、`entities/` 等传统 NestJS 目录。本项目已经统一使用 Zod + Drizzle，所以**不要直接保留生成的 DTO/Entity 模板**，应改写成 `*.schema.ts` 和 `*.model.ts`；
- 当前项目更推荐分别生成 `module`、`controller`、`service`，然后手工创建 `*.model.ts` 和 `*.schema.ts`；
- 执行生成前先加 `--dry-run`，确认会改哪些文件；
- CLI 的 `--no-spec` 只是不生成默认测试模板，不代表不写测试；项目仍要求手写针对性的 `.spec.ts`；
- 生成完成后检查 `AppModule` 或目标 Module 是否已经正确注册，不能只生成文件就结束。

### 4.2 本项目自定义模块生成器

因为 Nest 自带 `resource` 生成器会创建传统 DTO/Entity，不符合当前项目的 Zod + Drizzle 约定，所以项目提供了自己的模块生成器：

```bash
cd backend-nest

# 先预览将创建和修改哪些文件
pnpm generate:module user --dry-run

# 正式生成 user 模块
pnpm generate:module user

# 生成复合资源名
pnpm generate:module llm-config

# 复数不规则时手工指定
pnpm generate:module person --plural people

# 只生成文件，不自动修改 AppModule 和 Schema 聚合
pnpm generate:module user --no-register
```

生成资源 `user` 时会创建：

```text
src/users/
├─ user.model.ts           Drizzle Model，包含 id、name、timestamps()
├─ user.schema.ts          Zod 创建/更新/分页/路径参数 Schema
├─ user.service.ts         Drizzle 注入、分页和 CRUD 骨架
├─ user.controller.ts      REST Controller，统一响应与 Zod 校验
└─ users.module.ts         Module 组装
```

默认不生成测试文件。只有明确需要时才使用：

```bash
pnpm generate:module user --with-test
```

默认还会自动完成三件事：

1. 在 `src/database/schema/index.ts` 导入并聚合新 Model；
2. 在 `src/app.module.ts` 导入并注册新 Module；
3. 把新 Model 路径登记到 `drizzle.config.ts` 的显式 `schema` 列表。

安全策略：

- 已存在任意目标文件时整体中止，不覆盖现有代码；
- 支持 `--dry-run`，先查看将创建/更新的文件；
- 检测到本地 Prettier 时自动格式化生成文件和注册文件；
- 不自动生成迁移，也不自动执行数据库迁移；
- 生成器本身有独立测试：`pnpm test:generator`。

生成后的下一步：

1. 把模板中的 `name` 占位字段改成真实业务字段；
2. 根据业务修改 Model、Schema、Service 和 Controller；
3. 执行 `pnpm db:generate --name create_xxx` 生成迁移；
4. 人工检查 SQL，确认表归属后再执行 `pnpm db:migrate`；
5. 只有涉及认证、权限、数据一致性等关键链路时，再补充必要测试。

生成器源码位于 `backend-nest/scripts/generate-module.mjs`，测试位于 `backend-nest/scripts/generate-module.test.mjs`。

## 5. Controller 规范

### 5.1 使用 Zod Schema 校验参数

推荐写法：

```ts
@Post()
create(
  @Body({schema: createDemoNoteSchema})
input: CreateDemoNoteInput,
)
{
  return this.demoNoteService.create(input);
}
```

查询参数：

```ts
@Get()
list(
  @Query({schema: listDemoNotesQuerySchema})
query: ListDemoNotesQuery,
)
{
  return this.demoNoteService.list(query);
}
```

路径参数建议对整个 params 对象校验，错误详情会包含具体字段名：

```ts
@Get(':id')
getById(
  @Param({schema: demoNoteParamsSchema})
params: DemoNoteParams,
)
{
  return this.demoNoteService.getById(params.id);
}
```

不要同时维护 `class-validator` 装饰器和 Zod Schema，一个项目只保留一种主校验方式。

### 5.2 直接返回业务数据

```ts
return this.demoNoteService.getById(params.id);
```

ResponseInterceptor 会自动转换成：

```json
{
  "code": 0,
  "message": "success",
  "data": {}
}
```

不要手动 `return { code: 0, message: 'success', data }`。只有特殊场景才手工构造统一结构，而且 Interceptor 能识别并避免重复包装。

### 5.3 HTTP 状态码规则

- `GET` 成功默认 200；
- `POST` 成功默认 201；
- `PATCH`、`PUT`、`DELETE` 成功默认 200；
- 业务错误不要自己写 `@HttpCode(404)`，统一抛 `AppError`。

### 5.4 Swagger 注解

每个 Controller 至少添加 `@ApiTags`，每个接口至少添加 `@ApiOperation`。由于当前使用 Zod，而不是 Swagger 装饰器
DTO，响应示例暂时在 `@ApiOkResponse` / `@ApiCreatedResponse` 中手写。后续如果引入统一的 OpenAPI 生成插件，再集中替换。

## 6. Service 与依赖注入规范

### 6.1 通过构造函数注入依赖

正确：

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

不要在方法里 `new` 数据库连接、`new` 其他 Service 或直接读取全局配置。

### 6.2 服务间调用也使用依赖注入

假设会话模块要校验用户：

```ts
// users.module.ts
@Module({
  providers: [UserService],
  exports: [UserService],
})
export class UsersModule {}

// conversation.module.ts
@Module({
  imports: [UsersModule],
  providers: [ConversationService],
})
export class ConversationModule {}

// conversation.service.ts
@Injectable()
export class ConversationService {
  constructor(private readonly userService: UserService) {}

  async create(userId: string) {
    const user = await this.userService.findById(userId);
    if (!user) {
      throw new AppError({
        code: ErrorCode.RESOURCE_NOT_FOUND,
        message: '用户不存在',
      });
    }
    // 继续执行业务逻辑
  }
}
```

要点：

- 被调用模块必须在 `exports` 中导出 Service；
- 调用模块必须在 `imports` 中导入模块；
- 不要直接用 `new UserService()`，否则依赖注入、测试替身和生命周期都会失效；
- 出现循环依赖时先检查模块职责，确实无法拆分才使用 `forwardRef`，不要把 `forwardRef` 当常规写法。

### 6.3 异常统一使用 AppError

```ts
throw new AppError({
  code: ErrorCode.RESOURCE_NOT_FOUND,
  message: '示例记录不存在',
});
```

- 通用场景优先复用 `10xxx` 的通用业务码；
- 只有明确的领域错误才分配新码；
- 不写 `status_code`，HTTP 状态由 `common/errors/http-status.ts` 统一映射；
- 业务异常 `data` 默认 `null`，需要字段明细时才传结构化数据；
- 不要捕获异常后什么都不做，也不要每个方法都写一套 `return { code: ... }`。

### 6.4 事务写在 Service

涉及多张表或多步写入时，用 Drizzle 事务：

```ts
return this.db.transaction(async (tx) => {
  const [conversation] = await tx
    .insert(conversations)
    .values({userId, title: '新会话'})
    .returning();
  
  await tx.insert(messages).values({
    conversationId: conversation.id,
    role: 'user',
    content,
  });
  
  return conversation;
});
```

注意：

- 不要在事务中调用外部 LLM、HTTP 服务或等待用户输入；
- 事务回调里使用 `tx`，不要混用外层 `this.db`；
- 事务内抛出的异常会回滚，空值等情况要主动抛 `AppError`；
- 单条插入/更新不需要为了“看起来高级”强行包事务。

## 7. Drizzle 与数据库规范

### 7.1 Model 字段

- 表名与数据库列显式写 snake_case；
- TypeScript 字段使用 camelCase；
- 业务必须唯一的字段同时加数据库唯一索引；
- Service 查重不能代替唯一索引，高并发下必须由数据库兜底；
- 所有表统一使用 `src/database/columns/timestamps.ts` 提供的 `timestamps()`，固定包含 `createdAt` / `updatedAt` 两列；
- 主键 UUID、默认值、索引都在 Model 中声明，不靠口头约定。

公共时间列写法：

```ts
import { timestamps } from '../database/columns/timestamps';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: varchar('username', { length: 50 }).notNull(),
  // 展开后自动包含 createdAt / updatedAt
  ...timestamps(),
});
```

`timestamps()` 内部生成：

```text
createdAt → created_at，timestamp with time zone，默认 now()
updatedAt → updated_at，timestamp with time zone，默认 now()，Drizzle 更新时自动刷新
```

使用函数返回新列定义，而不是全项目共享一个常量对象，可以避免多个表复用同一个列 Builder 实例。

### 7.2 迁移流程

```bash
cd backend-nest

# 1. 修改或新增 *.model.ts
# 2. 生成 SQL 迁移

pnpm db:generate

# 3. 检查 src/database/migrations/*.sql

# 4. 应用迁移

pnpm db:migrate
```

规则：

- 已提交、已应用的迁移文件不要手工修改，新增变更应再生成一个迁移；
- 生成后必须阅读 SQL，不要不看就迁移；
- 迁移只负责表结构，不把业务种子数据混进普通表结构迁移；
- Model 文件名必须以 `.model.ts` 结尾；模块生成器会自动把它加入 `drizzle.config.ts` 的迁移列表。`users` / `user_tokens` 当前由 Alembic 管理，不加入 Drizzle 迁移列表。

### 7.3 查询与 SQL

- 优先用 Drizzle 查询构造器：`select`、`insert`、`update`、`delete`、`eq`、`and`；
- 必须写原生 SQL 时使用 `sql` 模板，不要把用户输入拼进字符串；
- 列表查询必须有稳定排序，例如 `createdAt desc + id desc`；
- 分页默认使用 `page`、`size`，返回 `{ total, list }`；
- 不在 Controller 中调用 Drizzle。

## 8. 统一响应与异常

### 8.1 成功响应

业务代码只返回数据：

```ts
return {total: 1, list};
```

实际响应：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "total": 1,
    "list": []
  }
}
```

### 8.2 常见异常

```ts
new AppError({
  code: ErrorCode.VALIDATION_ERROR,
  message: '标题长度需为 1～100 个字符',
});
```

| 场景          | 业务码     | HTTP |
|-------------|---------|------|
| Zod 或业务校验失败 | `10000` | 422  |
| 数据不存在       | `10001` | 404  |
| 唯一数据已存在     | `10002` | 409  |
| 需要登录        | `11007` | 401  |
| 无权限         | `11006` | 403  |
| 未处理异常       | `19000` | 500  |

完整列表见 `src/common/errors/error-code.ts`。

### 8.3 开发与生产异常

- 开发环境：未知异常返回 `exceptionType`、`exceptionMessage`、`stack`；
- 生产环境：未知异常 `data: null`，完整堆栈只写服务端日志；
- 不要把数据库密码、API Key、JWT 或用户敏感数据放进异常 `message` / `data`。

## 9. 日志规范

推荐使用 Nest 自带 `Logger`，它已经接入项目的 Pino：

```ts
import {Injectable, Logger} from '@nestjs/common';

@Injectable()
export class DemoNoteService {
  private readonly logger = new Logger(DemoNoteService.name);
  
  async create() {
    this.logger.log({title: '示例标题'}, '开始创建示例记录');
    // ...
  }
}
```

规范：

- 日志使用中文或清晰英文，消息要能说明发生了什么；
- 结构化字段优先作为对象传入，例如 `{ noteId }`；
- 禁止输出密码、API Key、Authorization Header、完整用户隐私数据；
- 可预期 4xx 不应刷成 `error` 堆栈；
- 业务代码不要自己初始化 Pino 实例。

Pino 的原理、`pino-http`、`nestjs-pino`、开发/生产日志格式、请求 ID 和脱敏细节见 [Pino 日志说明](Pino日志说明.md)。

## 10. 注释规范

本项目要求关键代码写中文注释，但不要写无意义注释。

应该写：

- 导出类、公共方法、复杂私有方法的职责；
- “为什么这样做”的业务规则和并发/事务原因；
- 不直观的数据库约束、错误码复用和边界条件；
- 特殊写法，例如 Drizzle 唯一约束错误转换、软删除、快照。

不需要写：

- `// 设置变量 i` 这类复述代码的注释；
- 每个 `if` 都解释一遍；
- 过期的 TODO。TODO 必须说明原因和后续动作。

## 11. 测试规范

本项目不追求“每个方法都配套单元测试”，按风险决定测试投入：

### 11.1 必须写的场景

- JWT、登录态、单账号单会话；
- 用户状态、权限等安全逻辑；
- 密码、密钥、加密等安全处理；
- 上下文裁剪、额度计算等复杂纯逻辑；
- 数据迁移和高风险数据库约束；
- 修复线上 bug 时，补一个能防止复发的回归测试。

### 11.2 通常不需要写的场景

- 简单 CRUD、字段透传；
- Controller 只调用一个 Service；
- 直白的 getter、DTO 映射、默认配置；
- 用大量 mock 复刻 Drizzle 的链式查询，这会把测试和实现细节绑死；
- 单纯为了让覆盖率数字好看。

### 11.3 优先级

1. 少量接口级 E2E / 真实数据库冒烟，优先验证完整链路；
2. 只对安全、认证、上下文裁剪等复杂逻辑写单元测试；
3. 普通模块以 `typecheck + lint + build + 手工接口验证` 为主；
4. 没有 CI 自动执行时，不堆维护成本高的测试；
5. 测试名描述行为，不写没有断言的空测试。

## 12. 提交前检查清单

```bash
cd backend-nest
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
pnpm test:generator
pnpm build
```

同时确认：

- 新文件命名符合 kebab-case；
- Controller 没有 SQL、没有手工拼响应、没有 try/catch；
- Service 没有 HTTP 参数装饰器；
- 新 Model 已加入 `src/database/schema/index.ts`；
- 新迁移 SQL 已人工检查；
- 新模块已在 `AppModule` 或其他父模块导入；
- 业务错误使用 `AppError` 和复用通用业务码；
- 没有提交 `.env`、密码、Token、API Key；
- 文档已同步更新。

## 13. 新手最容易犯的错误

| 错误                                  | 正确做法                              |
|-------------------------------------|-----------------------------------|
| 创建了 Controller 但忘记在 Module 注册       | 写入模块 `controllers` 并在父模块导入        |
| 创建了 Service 但忘记在 Module 注册          | 写入模块 `providers`                  |
| 在 Controller 里写 Drizzle 查询          | 把查询移到 Service                     |
| 用 `new Service()` 调用其他模块            | 通过 `imports` + 构造函数注入             |
| 在 Controller 里 `try/catch` 拼错误 JSON | `throw AppError`，由全局 Filter 处理    |
| 自己返回 `{ code: 0 }`                  | 直接返回数据，由 Interceptor 包装           |
| 用 Zod 校验后，Service 完全不兜底             | HTTP 格式交给 Zod，核心业务不变量在 Service 保留 |
| 只做 Service 查重，不加唯一索引                | Service 查重 + 数据库唯一索引双保险           |
| 修改已执行的迁移文件                          | 新增迁移文件                            |
| 日志打印整个请求体或 API Key                  | 只打印必要字段并脱敏                        |
| 把 `forwardRef` 当常规依赖注入              | 先拆清模块职责                           |
