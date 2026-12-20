# Sprig AI

基础 AI 聊天应用，前端使用 Vue 3，后端使用 FastAPI，数据库使用 PostgreSQL。

当前仓库已完成前端全部页面和本地 Mock 交互，后端已完成基础架构、统一响应与日志能力，以及一个从数据库模型到 FastAPI 接口的完整示例模块；正式业务接口由后端继续补充。

## 文档

- [业务需求设计文档](docs/业务需求设计文档.md)
- [技术架构设计文档](docs/技术架构设计文档.md)
- [前端接口接入契约](docs/前端接口接入契约.md)
- [从模型到接口完整示例](docs/从模型到接口示例.md)
- [通用业务状态码](docs/通用业务状态码.md)
- [后端依赖管理说明](docs/后端依赖管理说明.md)
- [数据库迁移说明](docs/数据库迁移说明.md)

## 目录

```text
sprig-ai/
├─ frontend/      Vue 3 + TypeScript + Vite + Naive UI + Tailwind CSS
├─ backend/       FastAPI + SQLAlchemy + Alembic + uv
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

要求：Python 3.12+、uv。

```bash
cd backend
uv sync
cp .env.example .env
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```

`uv sync` 会根据 `pyproject.toml` 和 `uv.lock` 创建 `.venv`，同时安装运行时依赖和 `dev` 开发依赖。

默认地址：

- API：`http://127.0.0.1:8000/api/v1/health`
- OpenAPI：`http://127.0.0.1:8000/docs`
- 示例接口：`http://127.0.0.1:8000/api/v1/demo/notes`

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

`pyproject.toml`、`uv.lock` 的职责、各依赖管理方式的对比以及为什么选择 uv，见 [后端依赖管理说明](docs/后端依赖管理说明.md)。

数据库迁移文件由 Alembic 管理。当前首个迁移只创建用于流程演示的 `demo_notes` 表，正式业务表将在后续模块中逐步添加。为什么数据库可能还没有表、首次如何建库和执行迁移、以后新增模型如何生成迁移，见 [数据库迁移说明](docs/数据库迁移说明.md)。

## 本地 PostgreSQL

如果本机已安装 Docker，可以使用：

```bash
docker compose -f deploy/docker-compose.dev.yml up -d
```

默认连接信息见 `backend/.env.example` 与 `deploy/docker-compose.dev.yml`。
