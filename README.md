# Sprig AI

基础 AI 聊天应用，前端使用 Vue 3，后端目前使用 FastAPI，数据库使用 PostgreSQL；同时提供独立的 NestJS 基础架构用于后续 Node.js 后端迁移。

当前仓库已完成前端全部页面和本地 Mock 交互，后端已完成基础架构、统一响应与日志能力，以及一个从数据库模型到 FastAPI 接口的完整示例模块；正式业务接口由后端继续补充。

## 文档

完整文档已按技术栈分类，统一入口见 [Sprig AI 文档总目录](docs/README.md)。

- 通用：产品需求、技术架构、会话设计、业务状态码、后续规划
- 前端：Vue 3 接口接入契约
- Node 端：NestJS、Drizzle、migration、Pino、开发规范和模块生成器
- Python 端：FastAPI、SQLAlchemy、Alembic、uv、Pydantic 和日志

## 目录

```text
sprig-ai/
├─ frontend/      Vue 3 + TypeScript + Vite + Naive UI + Tailwind CSS
├─ backend/       FastAPI + SQLAlchemy + Alembic + uv
├─ backend-nest/  NestJS + Drizzle + PostgreSQL（基础架构 + 教学示例）
├─ deploy/        本地基础设施配置
└─ docs/          架构与业务文档
```

## 前端开发

要求：Node.js 20+、pnpm。

```bash
cd frontend
pnpm install
pnpm dev
```

默认地址：`http://localhost:5173`。开发环境通过 `frontend/.env.development` 启用前端 Mock 数据，可直接使用演示账号 `demo / sprig1234` 或注册新账号体验全部页面。接入真实后端时设置 `VITE_USE_MOCKS=false`，开发服务器会将 `/api` 代理到 `http://127.0.0.1:8000`。

常用检查：

```bash
pnpm typecheck
pnpm lint
pnpm build
```

## 后端开发

要求：Python 3.12+、uv、PostgreSQL。首次使用本机 PostgreSQL 时，先创建数据库并在 `backend/.env` 中配置本机账号，再执行迁移：

```bash
cd backend
uv sync
test -f .env || cp .env.example .env
# 编辑 .env，将 DATABASE_URL 改为本机 PostgreSQL 账号
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```

`uv sync` 会根据 `pyproject.toml` 和 `uv.lock` 创建 `.venv`，同时安装运行时依赖和 `dev` 开发依赖。

默认地址：

- API：`http://127.0.0.1:8000/api/v1/health`
- OpenAPI：`http://127.0.0.1:8000/docs`
- 示例接口：`http://127.0.0.1:8000/api/v1/demo/notes`

在 Swagger 调试受保护接口时：先调用 `POST /api/v1/auth/login` 获取 `access_token`，点击页面右上角 `Authorize`，粘贴 token 后授权即可。Swagger 会自动添加 `Bearer ` 前缀，不需要手动输入 `Bearer`。

常用检查：

```bash
uv run pytest -q
uv run ruff check .
uv run mypy app
```

新增依赖统一使用 uv，不要只执行 `pip install`：

```bash
uv add redis           # 新增运行时依赖
uv add --dev pytest-cov # 新增开发依赖
uv remove redis        # 删除依赖
```

`pyproject.toml`、`uv.lock` 的职责、各依赖管理方式的对比以及为什么选择 uv，见 [后端依赖管理说明](docs/Python端/后端依赖管理说明.md)。

数据库迁移文件由 Alembic 管理。当前首个迁移只创建用于流程演示的 `demo_notes` 表，正式业务表将在后续模块中逐步添加。为什么数据库可能还没有表、首次如何建库和执行迁移、以后新增模型如何生成迁移，见 [数据库迁移说明](docs/Python端/数据库迁移说明.md)。

## NestJS 后端开发（基础架构）

`backend-nest/` 是独立的 NestJS 12 基础工程，包含配置校验、Pino 日志、Drizzle 数据库连接、统一响应/异常、Zod 校验、健康检查、Swagger、用户与鉴权模块以及隔离的教学模块 `demo-notes`。LLM、会话、消息等业务后续继续补充；Nest 当前只读写现有用户表，不修改 FastAPI 正式表结构。

要求：Node.js 22.12+、pnpm、本机 PostgreSQL。

```bash
cd backend-nest
pnpm install
cp .env.example .env
# 编辑 .env，将 DATABASE_URL 改为本机 PostgreSQL 的 postgresql:// 连接串
pnpm db:migrate
pnpm start:dev
```

默认地址：

- 存活检查：`http://127.0.0.1:3000/api/v1/health/live`
- 就绪检查：`http://127.0.0.1:3000/api/v1/health/ready`
- 教学示例：`http://127.0.0.1:3000/api/v1/demo/notes`
- 用户注册：`POST http://127.0.0.1:3000/api/v1/auth/register`
- 用户登录：`POST http://127.0.0.1:3000/api/v1/auth/login`
- 当前用户：`GET http://127.0.0.1:3000/api/v1/auth/me`
- OpenAPI 文档：`http://127.0.0.1:3000/docs`

常用检查：

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
pnpm generate:module user --dry-run  # 预览按项目规范生成模块
pnpm generate:module user            # 生成模块代码
```

当前唯一迁移只创建教学表 `nest_demo_notes`，不会和 FastAPI 的 `demo_notes` 冲突。学习完整链路请阅读 [NestJS 从模型到接口示例](docs/Node端/NestJS从模型到接口示例.md)，编写新模块前先阅读 [NestJS 开发规范](docs/Node端/NestJS开发规范.md)。

## 本地 PostgreSQL

项目默认使用本机 PostgreSQL，不依赖 Docker。首次使用时确认服务已经启动，并创建一次 `sprig_ai` 数据库：

```bash
# Homebrew PostgreSQL 的 psql 可能不在默认 PATH 中
export PATH="/opt/homebrew/bin:$PATH"

pg_isready -h localhost -p 5432
createdb -h localhost -p 5432 -U "$USER" sprig_ai

cd backend
test -f .env || cp .env.example .env
# 修改 .env 中的 DATABASE_URL 为本机 PostgreSQL 账号
uv run alembic upgrade head
uv run alembic current
```

`uv run alembic current` 输出 `20261217_0001 (head)`，并且数据库中存在 `alembic_version` 和 `demo_notes`，就表示首次初始化完成。

如果更希望使用 Docker，也可以选择：

```bash
docker compose -f deploy/docker-compose.dev.yml up -d
```

Docker Compose 默认使用 `sprig / sprig`，与本机 PostgreSQL 二选一。完整排查步骤见 [数据库迁移说明](docs/Python端/数据库迁移说明.md)。
