# NestJS 后端基础架构

> 本文档描述 `backend-nest/` 当前已经落地的基础设施、用户鉴权模块与教学示例。LLM、会话、消息等业务尚未迁移；现有 FastAPI 后端的物理表结构保持不变。

## 1. 目标与边界

`backend-nest/` 是后续使用 Node.js 重写现有后端功能的基础工程，第一阶段只解决“服务能稳定启动、配置能校验、日志能追踪、数据库能连接、错误能统一、接口能检查”的问题。

本阶段已包含：

- NestJS 应用入口与模块化结构；
- `@nestjs/config` 环境变量加载和 Zod 启动校验；
- Pino 日志、开发/生产格式区分、请求 ID、敏感字段脱敏；
- Drizzle ORM + `pg` 的 PostgreSQL 连接模块；
- 全局统一响应 `{ code, message, data }`；
- `AppError` 与全局异常过滤器；
- NestJS 12 原生 Standard Schema 校验管道（Zod）；
- Terminus 健康检查；
- Swagger / OpenAPI；
- 用户资料、注册、用户名/手机号登录、Argon2id、JWT 和 `user_tokens` 单会话；
- 自定义模块生成器及生成器测试；
- 一个完全隔离的教学示例 `demo-notes`（Model → Schema → Service → Controller）；
- 单元测试、E2E 测试和基础文档。

本阶段明确不包含：

- LLM 配置、API Key 加密、模型适配器；
- 性格模板、会话、消息、快照；
- 流式聊天和任何正式业务表。

为了演示完整链路，项目额外创建了一张教学表 `nest_demo_notes`，它不会和现有 FastAPI 的 `demo_notes` 表冲突。用户模块复用现有 `users` / `user_tokens` 表，在 Nest 正式接管迁移前不修改其物理结构。

这些内容将在后续按模块逐步接入，基础设施只提供接入点，不提前写“占位业务代码”。

## 2. 技术选型

| 领域     | 选择                                   | 原因                                                                                                 |
|--------|--------------------------------------|----------------------------------------------------------------------------------------------------|
| Web 框架 | NestJS 12 + 默认 Express Adapter       | 模块、依赖注入、Guard、Pipe、Interceptor、Filter 完整；Express 中间件和现有生态兼容性更好。当前不引入 FastifyAdapter，避免同时理解两套适配器差异。 |
| 语言     | TypeScript strict                    | 与前端技术栈一致，强制类型检查，降低接口契约漂移。                                                                          |
| 数据库访问  | Drizzle ORM + `pg`                   | Schema 即类型，SQL 行为直观；不需要引入 Repository/Ports 抽象；`@nestjs/drizzle` 是 Nest 第一方集成。                      |
| 鉴权   | `@nestjs/jwt` + 自定义 Guard         | 当前只有单一 JWT Bearer 场景，自定义 Guard 可直接校验 JWT、`user_tokens` 和用户状态，避免引入 Passport 抽象。                    |
| 密码安全 | Argon2id                           | 与现有 Python 后端的密码哈希方向一致，不保存明文或可逆密码。                                                          |
| 入参校验   | Zod + `StandardSchemaValidationPipe` | NestJS 12 原生支持 Standard Schema，不依赖 `class-validator` 装饰器，也能复用前端同类的 Schema 思路。                      |
| 日志     | `nestjs-pino` + Pino                 | 请求上下文、请求 ID、结构化字段和脱敏开箱可用；开发环境可读，生产环境输出 JSON。                                                       |
| 健康检查   | `@nestjs/terminus`                   | 区分进程存活和数据库就绪，后续可扩展 Redis、下游服务等探针。                                                                  |
| 接口文档   | `@nestjs/swagger`                    | 自动生成 OpenAPI，并提供 Bearer JWT 授权入口，方便后续鉴权接口调试。                                                       |
| 包管理    | pnpm                                 | 安装快、依赖隔离严格，锁文件可复现。                                                                                 |
| 测试     | Jest + ts-jest + Supertest           | NestJS 默认组合。Nest 12 第一方包是 ESM-only，因此测试配置使用 ESM 模式。                                                |

### 为什么没有 Ports / Repository

业务代码按 `Controller -> Service -> Drizzle` 流动：

- Controller 只负责接收请求和返回数据；
- Service 写业务规则、事务和查询；
- Drizzle Schema 定义数据库表，直接注入 `@InjectDrizzle()` 使用。

当前业务不计划在可预见的阶段替换 PostgreSQL，也没有多个数据库实现，因此额外增加 `ports/`、`repository/`、`domain entity/`
只会增加跳转层数。若未来确实出现多存储实现或外部系统适配，再按具体需求抽象，不提前设计。

## 3. 目录结构

```text
backend-nest/
├─ .env.example
├─ drizzle.config.ts
├─ scripts/
│  ├─ generate-module.mjs       # 按项目规范生成模块
│  └─ generate-module.test.mjs  # 生成器测试
├─ src/
│  ├─ main.ts
│  ├─ app.module.ts
│  ├─ config/
│  │  ├─ env.ts
│  │  └─ logger.config.ts
│  ├─ common/
│  │  ├─ errors/
│  │  │  ├─ error-code.ts
│  │  │  ├─ app-error.ts
│  │  │  └─ http-status.ts
│  │  ├─ http/
│  │  │  ├─ api-response.ts
│  │  │  └─ skip-response-wrap.decorator.ts
│  │  ├─ interceptors/
│  │  │  └─ response.interceptor.ts
│  │  ├─ filters/
│  │  │  └─ global-exception.filter.ts
│  │  └─ validation/
│  │     └─ create-validation-pipe.ts
│  ├─ database/
│  │  ├─ database.module.ts
│  │  ├─ columns/timestamps.ts
│  │  ├─ schema/index.ts
│  │  └─ migrations/
│  │     ├─ 0000_create_nest_demo_notes.sql
│  │     └─ meta/
│  ├─ demo-notes/
│  │  ├─ demo-note.model.ts
│  │  ├─ demo-note.schema.ts
│  │  ├─ demo-note.service.ts
│  │  ├─ demo-note.controller.ts
│  │  └─ demo-notes.module.ts
│  ├─ auth/
│  │  ├─ auth.module.ts
│  │  ├─ auth.controller.ts
│  │  ├─ auth.service.ts
│  │  ├─ auth-token.service.ts
│  │  ├─ auth-token.model.ts
│  │  ├─ password.service.ts
│  │  ├─ auth.guard.ts
│  │  ├─ current-user.decorator.ts
│  │  └─ public.decorator.ts
│  ├─ users/
│  │  ├─ user.model.ts
│  │  ├─ user.presenter.ts
│  │  ├─ user.schema.ts
│  │  ├─ user.service.ts
│  │  ├─ user.controller.ts
│  │  └─ users.module.ts
│  ├─ health/
│  │  ├─ health.module.ts
│  │  ├─ health.controller.ts
│  │  └─ database.health.ts
│  └─ openapi/
│     └─ swagger.ts
└─ test/
   ├─ app.e2e-spec.ts
   ├─ setup-env.ts
   └─ jest-e2e.json
```

后续业务目录示例：

```text
src/
├─ llm-config/    LLM 配置与协议适配
├─ persona/       性格模板与种子
├─ conversation/  会话、会话配置
└─ message/       消息、快照与流式生成
```

每个业务模块内部仍保持简单分层：

```text
conversation/
├─ conversation.module.ts
├─ conversation.controller.ts
├─ conversation.service.ts
├─ conversation.schema.ts
└─ conversation.model.ts
```

- `controller`：路由、鉴权、入参校验、调用 Service；
- `service`：业务规则、事务、调用 Drizzle；
- `schema`：Zod 请求 Schema 与响应类型；
- `model`：Drizzle 表定义。

## 4. 请求生命周期

```text
HTTP 请求
  → Pino 中间件（生成/透传 X-Request-ID）
  → CORS
  → 全局前缀 /api/v1
  → 全局 JwtAuthGuard（公开接口通过 @Public() 跳过）
  → StandardSchemaValidationPipe（Zod 校验）
  → Controller
  → Service
  → Drizzle / PostgreSQL
  → ResponseInterceptor 包装 { code, message, data }
  → HTTP 响应

任意步骤抛出异常
  → GlobalExceptionFilter
  → 统一映射为 { code, message, data }
```

`AppModule` 通过 `APP_PIPE`、`APP_INTERCEPTOR`、`APP_FILTER` 注册全局能力，因此正式启动和测试环境行为一致。

`JwtAuthGuard` 不是写在 `AppModule.providers` 中，而是由 `AuthModule` 通过 `APP_GUARD` 注册。`APP_GUARD` 会让该 Guard 全局生效，`AppModule` 只需要导入 `AuthModule`。Module、依赖注入、全局 Guard 和 `@CurrentUser()` 的完整链路见 [NestJS 模块与全局鉴权说明](NestJS模块与全局鉴权说明.md)。

## 5. 环境变量与启动校验

配置项定义在 `src/config/env.ts`，启动时由 Zod 校验。配置错误会直接中止启动，不会带着无效配置进入运行状态。

| 变量             | 默认值                       | 说明                                    |
|----------------|---------------------------|---------------------------------------|
| `NODE_ENV`     | `development`             | `development` / `test` / `production` |
| `PORT`         | `3000`                    | HTTP 服务端口                             |
| `API_PREFIX`   | `api/v1`                  | 自动去掉首尾斜杠                              |
| `APP_NAME`     | `Sprig AI Node API`       | 日志与文档显示名称                             |
| `APP_VERSION`  | `0.1.0`                   | 文档版本                                  |
| `DOCS_ENABLED` | 开发/测试为 `true`，生产为 `false` | 是否启用 Swagger                          |
| `DATABASE_URL` | 必填                        | 必须是 `postgresql://` 或 `postgres://`   |
| `LOG_LEVEL`    | 开发环境 `debug`，其他环境 `info`  | Pino 日志级别                             |
| `LOG_TO_FILE`  | `false`                   | 是否同时写入本地文件                            |
| `LOG_FILE_PATH` | `logs/app.log`           | 文件日志路径，相对启动进程当前目录                     |
| `LOG_FILE_MAX_BYTES` | `10485760`          | 单个日志文件最大字节数，默认 10 MB                   |
| `LOG_FILE_BACKUP_COUNT` | `5`                | 保留的历史日志文件数量                           |
| `CORS_ORIGINS` | `http://localhost:5173`   | 多个来源用逗号分隔，支持 `*`                      |

启动前执行：

```bash
cd backend-nest
cp .env.example .env
# 编辑 .env 中的 DATABASE_URL
pnpm start:dev
```

注意：

- `DATABASE_URL` 校验失败时只输出字段和原因，不会把连接串中的密码写进错误信息；
- 不提交真实 `.env`，只提交 `.env.example`；
- 使用 `pnpm` 管理依赖，不要直接 `npm install` 或手动改 `node_modules`。

## 6. 统一响应与异常

### 6.1 正常响应

普通 Controller 直接返回业务数据，`ResponseInterceptor` 自动包装：

```json
{
  "code": 0,
  "message": "success",
  "data": {}
}
```

已经符合 `{ code, message, data }` 的返回值不会重复包装。SSE、文件下载等需要直接操作 Response
的接口使用 `@SkipResponseWrap()` 跳过。

### 6.2 业务异常 AppError

Service 遇到可预期业务错误时直接抛出：

```ts
throw new AppError({
  code: ErrorCode.RESOURCE_ALREADY_EXISTS,
  message: '同名记录已存在',
  data: {field: 'name'},
});
```

`AppError` 只包含：

- `code`：业务状态码；
- `message`：可以返回给前端的业务消息；
- `data`：可选结构化详情。

`AppError` 不包含 `status_code`。业务代码不决定 HTTP 状态，HTTP 映射统一在 `common/errors/http-status.ts` 维护。

### 6.3 状态码分段

沿用现有 Python 后端约定：

- `0`：成功；
- `10xxx`：通用业务错误；
- `11xxx`：认证与权限；
- `12xxx`：LLM 与聊天；
- `13xxx`：服务间调用；
- `19xxx`：系统与 HTTP 协议；
- `20xxx+`：后续模块自行分配。

完整编码见 `src/common/errors/error-code.ts`，与 [通用业务状态码](../通用/通用业务状态码.md) 保持一致。

### 6.4 全局异常处理

`GlobalExceptionFilter` 统一处理三类异常：

1. `AppError`：按业务码映射 HTTP 状态，保留业务 `data`；
2. `HttpException`：404、405、409 等框架异常转换为统一业务码；
3. 未处理异常：固定返回 `19000 / 服务器内部错误`。

本地开发环境对未处理异常返回：

```json
{
  "code": 19000,
  "message": "服务器内部错误",
  "data": {
    "exceptionType": "Error",
    "exceptionMessage": "实际异常消息",
    "stack": "..."
  }
}
```

生产环境 `data` 固定为 `null`，完整堆栈只写服务端日志。

## 7. 请求参数校验

Controller 使用 NestJS 12 原生 Standard Schema：

```ts
const loginSchema = z.object({
  username: z.string().min(1),
});

@Post('login')
login(@Body({schema: loginSchema})
body: z.infer<typeof loginSchema>
)
{
  return this.authService.login(body);
}
```

全局 `StandardSchemaValidationPipe` 会：

- 校验请求参数；
- 返回 Zod transform 后的值；
- 校验失败时抛出 `AppError(VALIDATION_ERROR)`；
- 全局过滤器最终返回 HTTP 422 和统一错误结构。

## 8. 数据库与迁移

`DatabaseModule` 使用 `@nestjs/drizzle` 的 `forRootAsync`：

- 从 `ConfigService` 读取 `DATABASE_URL`；
- 使用 `drizzle-orm/node-postgres` 的 `drizzle()` 与 `pg` 连接池；
- 设置 `casing: 'snake_case'`，TypeScript 侧使用 camelCase，数据库列使用 snake_case；
- 应用关闭时自动关闭连接池；
- 模块标记为 `@Global()`，业务模块直接注入。

业务 Service 示例：

```ts
import {InjectDrizzle} from '@nestjs/drizzle';
import type {NodePgDatabase} from 'drizzle-orm/node-postgres';
import {schema} from '../database/schema';

@Injectable()
export class ConversationService {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
  ) {
  }
}
```

当前 `src/database/schema/index.ts` 聚合了教学表 `demoNotes`、用户表 `users` 和会话表 `userTokens`；其中只有 `nest_demo_notes` 由 Drizzle 迁移创建。`users` / `user_tokens` 的物理结构当前仍由 Alembic 管理，Nest 只通过 Drizzle 读写。

`drizzle.config.ts` 的 `schema` 使用显式列表，只放 Drizzle 负责结构迁移的 Model。模块生成器会自动把新生成的 Model 加入该列表；`users` 和 `auth-token` 在 Nest 正式接管迁移前不要加入。

首次拉取项目后直接应用已有迁移：

```bash
cd backend-nest
pnpm db:migrate
```

以后修改或新增 Model 时再执行 `pnpm db:generate` 生成新迁移，检查 SQL 后执行 `pnpm db:migrate`。

首次使用本机 PostgreSQL 时，数据库本身仍需要手动创建一次，Node 后端不会自动创建数据库。

## 9. 日志与请求 ID

使用 `nestjs-pino`：

- 开发环境：`pino-pretty` 输出可读日志；
- 生产环境：单行 JSON 输出到 stdout；
- 可选文件输出：`LOG_TO_FILE=true` 时同时写控制台和 `pino-roll` 轮转文件；
- 每条日志带 `service`、`version`、`environment`；
- HTTP 请求带 `requestId`；
- 自动生成或透传 `X-Request-ID`，并写入响应头；
- `authorization`、`cookie`、`x-api-key`、`x-service-token`、`set-cookie` 自动脱敏；
- 4xx 业务拒绝记录 `warn`，5xx 和未知异常记录 `error` 与完整堆栈。

调用方可以传入：

```http
X-Request-ID: trace-20261227-001
```

格式必须为 1 到 128 位字母、数字、`.`、`_`、`:`、`-`，否则服务端生成 UUID。响应会返回同一个 `X-Request-ID`，便于跨服务排查。

## 10. 健康检查

| 接口                         | 作用                  | 是否访问数据库         |
|----------------------------|---------------------|-----------------|
| `GET /api/v1/health/live`  | 证明 Node 进程存活        | 否               |
| `GET /api/v1/health/ready` | 证明应用和 PostgreSQL 可用 | 是，执行 `SELECT 1` |

两个接口都返回统一结构。`ready` 失败时 Terminus 抛出
503，由全局异常过滤器转换为 `{ code: 19001, message: '服务暂时不可用', data: null }`。

`ready` 的超时时间为 2 秒，避免数据库不可达时长时间占用探针请求。

## 11. OpenAPI 文档

`DOCS_ENABLED=true` 时注册：

- `/docs`：Swagger UI；
- `/openapi.json`：OpenAPI JSON。

文档中预留了名为 `access-token` 的 Bearer JWT 认证方案。后续受保护接口只需要添加：

```ts
@ApiBearerAuth('access-token')
```

即可在 Swagger UI 右上角 `Authorize` 中粘贴 token 调试接口。

`NODE_ENV=production` 且未显式设置 `DOCS_ENABLED=true` 时，默认关闭文档。

## 12. 启动与验证

```bash
cd backend-nest
pnpm install
cp .env.example .env
# 修改 DATABASE_URL
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm test:generator
pnpm build
pnpm start:dev
```

测试说明：

- 单元测试只保留启动配置、密码哈希、AuthService 和 JWT 校验等高风险逻辑；
- E2E 覆盖健康检查、统一响应、Zod 校验、教学 demo 与鉴权路由链路；
- 模块生成器使用 Node 内置测试运行器，覆盖命名转换、dry-run、自动注册和防覆盖；
- E2E 测试使用 mock Drizzle 实例，不依赖本机 PostgreSQL 是否启动；
- 真正调用 `/api/v1/demo/notes` 前，需要先执行 `pnpm db:migrate` 创建 `nest_demo_notes`；健康检查也只会执行 `SELECT 1`
  ，不会访问业务表。

## 13. 后续模块接入顺序

建议按以下顺序把现有 FastAPI 业务迁移过来：

1. 用户与认证：用户表、`user_tokens`、JWT 登录与 Guard；
2. LLM 配置：配置表、API Key 加密、协议适配器；
3. 性格模板：内置模板、用户模板、种子服务；
4. 会话与会话配置：会话创建、配置快照、分页列表；
5. 消息与快照：消息持久化、快照详情、分页；
6. 聊天生成：上下文裁剪、流式输出、标题生成。

每迁移一个模块就同时补充对应测试和文档，避免一次性堆叠大量未验证业务代码。

## 14. 学习文档

- [NestJS 开发规范](NestJS开发规范.md)：分层、命名、依赖注入、异常、数据库、测试和提交检查。
- [NestJS 模块与全局鉴权说明](NestJS模块与全局鉴权说明.md)：Module、Provider、全局 `APP_GUARD`、`JwtAuthGuard` 和 `CurrentUser`。
- [NestJS 鉴权与用户模块设计](NestJS鉴权与用户模块设计.md)：用户、JWT、单会话和鉴权接口设计。
- [NestJS 从模型到接口示例](NestJS从模型到接口示例.md)：逐文件讲解 `demo-notes` 的完整链路。
- [Drizzle ORM 与数据库迁移说明](DrizzleORM与数据库迁移说明.md)：Drizzle Model、查询、migration、`drizzle-kit` 命令和团队协作流程。
- [Pino 日志说明](Pino日志说明.md)：Pino、`pino-http`、`nestjs-pino`、请求 ID、日志级别和脱敏。
