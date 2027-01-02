# Sprig AI NestJS 后端

这是 Sprig AI 的 Node.js 后端基础架构，使用 NestJS 12、TypeScript、PostgreSQL、Drizzle ORM、Zod、Pino 和 Swagger。

当前目录包含基础设施、用户与鉴权模块以及一个隔离的 `demo-notes` 教学模块；LLM 配置、会话、消息等业务后续继续补充。Nest 当前只读写现有用户表，不修改 `backend/` 下的 FastAPI 正式表结构。

## 技术栈

- **NestJS 12 + Express Adapter**：模块化依赖注入、统一异常与拦截器机制，先保持 Express 生态兼容性。
- **Drizzle ORM + pg**：类型安全 SQL，直接使用 PostgreSQL 连接池。
- **Zod + StandardSchemaValidationPipe**：接口入参校验，不引入 `class-validator`。
- **nestjs-pino + Pino**：开发环境可读日志、生产环境 JSON 日志，支持请求 ID 和敏感字段脱敏。
- **@nestjs/terminus**：进程存活检查与 PostgreSQL 就绪检查。
- **@nestjs/swagger**：OpenAPI 文档，支持 JWT Bearer 鉴权配置入口。
- **@nestjs/jwt + Argon2id**：Access Token 签发、单账号单会话和密码安全存储。

## 环境要求

- Node.js >= 22.12
- pnpm 10+
- PostgreSQL

## 本地启动

```bash
cd backend-nest
pnpm install
cp .env.example .env
# 编辑 .env，将 DATABASE_URL 改为本机 PostgreSQL 连接串
pnpm db:migrate
pnpm start:dev
```

默认地址：

- 存活检查：`http://127.0.0.1:3000/api/v1/health/live`
- 就绪检查：`http://127.0.0.1:3000/api/v1/health/ready`
- 示例接口：`http://127.0.0.1:3000/api/v1/demo/notes`
- 用户注册：`POST http://127.0.0.1:3000/api/v1/auth/register`
- 用户登录：`POST http://127.0.0.1:3000/api/v1/auth/login`
- 当前用户：`GET http://127.0.0.1:3000/api/v1/auth/me`
- OpenAPI 文档：`http://127.0.0.1:3000/docs`
- OpenAPI JSON：`http://127.0.0.1:3000/openapi.json`

`DATABASE_URL` 必须使用 `postgresql://` 或 `postgres://`，不能直接复用 FastAPI 的 `postgresql+asyncpg://` 前缀。

## 常用命令

```bash
pnpm typecheck       # TypeScript 类型检查
pnpm lint            # oxlint 静态检查
pnpm test            # 单元测试
pnpm test:e2e        # E2E 测试
pnpm test:generator  # 模块生成器测试
pnpm build           # 生产构建
pnpm start:prod      # 运行构建产物
pnpm db:generate     # 修改 Model 后生成迁移
pnpm db:migrate      # 执行数据库迁移（首次启动前也需要执行）
pnpm generate:module user            # 按项目规范生成模块
pnpm generate:module user --dry-run  # 只预览，不写文件
```

## 目录约定

```text
scripts/
├─ generate-module.mjs      按项目规范生成模型到接口的完整模块骨架
└─ generate-module.test.mjs 生成器测试

src/
├─ main.ts                 应用启动与全局基础设施装配
├─ app.module.ts           根模块，只组装基础模块
├─ config/                 环境变量与 Pino 配置
├─ common/                 统一响应、异常、校验等通用能力
├─ database/               Drizzle 连接、Schema 聚合与迁移
├─ demo-notes/             教学示例模块（Model → Schema → Service → Controller）
├─ auth/                   注册、登录、JWT、user_tokens、全局 Guard
├─ users/                  用户 Model、资料更新和安全 UserOut
├─ health/                 存活检查与数据库就绪检查
└─ openapi/                Swagger 配置
```

后续业务按 `模块名/` 组织，例如 `auth/`、`llm-config/`、`conversation/`。每个模块内使用 `controller` 接收 HTTP、`service` 写业务逻辑、`schema` 定义 Zod 入参和 Drizzle 表；不额外引入 Ports、Repository 等抽象层。

推荐阅读顺序：

- [NestJS 开发规范](../docs/Node端/NestJS开发规范.md)
- [NestJS 模块与全局鉴权说明](../docs/Node端/NestJS模块与全局鉴权说明.md)
- [NestJS 鉴权与用户模块设计](../docs/Node端/NestJS鉴权与用户模块设计.md)
- [NestJS 从模型到接口示例](../docs/Node端/NestJS从模型到接口示例.md)
- [NestJS 后端基础架构](../docs/Node端/NestJS后端基础架构.md)
- [Drizzle ORM 与数据库迁移说明](../docs/Node端/DrizzleORM与数据库迁移说明.md)
- [Pino 日志说明](../docs/Node端/Pino日志说明.md)

## 按项目规范生成模块

项目内置生成器默认创建 `model`、`schema`、`service`、`controller`、`module`，自动聚合 Model、注册 Module，并在本地有 Prettier 时自动格式化：

```bash
cd backend-nest
pnpm generate:module user --dry-run
pnpm generate:module user

# 只有明确需要时才额外生成最小 Schema 测试
pnpm generate:module user --with-test
```

生成后按照终端提示修改 `name` 占位字段，再执行 `pnpm db:generate` 和 `pnpm db:migrate`。生成器不会自动迁移数据库。
