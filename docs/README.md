# Sprig AI 文档总目录

> 这里是项目文档唯一总入口。按“通用、前端、Node 端、Python 端”分类，避免不同技术栈的说明混在一起。

## 通用文档

与具体语言无关的产品、架构和跨端约定：

| 文档 | 内容 |
| --- | --- |
| [业务需求设计文档](通用/业务需求设计文档.md) | 用户、登录、聊天、会话、LLM 配置和业务的整体需求 |
| [技术架构设计文档](通用/技术架构设计文档.md) | 系统分层、数据库、接口规范、日志、异常和整体架构 |
| [会话相关业务设计](通用/会话相关业务设计.md) | 会话、会话配置、性格模板、消息、快照和生成流程 |
| [通用业务状态码](通用/通用业务状态码.md) | `code=0` 成功约定、`10xxx`～`19xxx` 分段及具体业务码 |
| [后续功能规划](通用/后续功能规划.md) | 后续阶段计划、待办功能与迁移顺序 |

## 前端文档

Vue 3 + TypeScript + Vite + Naive UI：

| 文档 | 内容 |
| --- | --- |
| [前端接口接入契约](前端/前端接口接入契约.md) | 前后端统一响应、字段命名、错误处理、分页和聊天接口接入约定 |

相关代码目录：[frontend](../frontend/)

## Node 端文档

NestJS 12 + TypeScript + Drizzle ORM + PostgreSQL：

| 文档 | 内容 |
| --- | --- |
| [NestJS 后端基础架构](Node端/NestJS后端基础架构.md) | NestJS 基础工程、配置、日志、数据库、健康检查、Swagger |
| [NestJS 鉴权与用户模块设计](Node端/NestJS鉴权与用户模块设计.md) | 用户、JWT、user_tokens、单账号单会话、Guard 和接口设计 |
| [NestJS 模块与全局鉴权说明](Node端/NestJS模块与全局鉴权说明.md) | Module、依赖注入、全局 `JwtAuthGuard`、`APP_GUARD` 和 `CurrentUser` 完整链路 |
| [NestJS 开发规范](Node端/NestJS开发规范.md) | 分层、命名、DTO/Zod、Nest CLI、自定义生成器、依赖注入、异常、测试和提交清单 |
| [NestJS 从模型到接口示例](Node端/NestJS从模型到接口示例.md) | `demo-notes` 从 Drizzle Model 到 Controller 的逐层说明 |
| [Drizzle ORM 与数据库迁移说明](Node端/DrizzleORM与数据库迁移说明.md) | Drizzle Model、查询、migrate 概念、`drizzle-kit` 命令和团队协作 |
| [Pino 日志说明](Node端/Pino日志说明.md) | Pino、`pino-http`、`nestjs-pino`、请求 ID、日志级别和脱敏 |

相关代码目录：[backend-nest](../backend-nest/)

## Python 端文档

FastAPI + SQLAlchemy + Alembic + uv：

| 文档 | 内容 |
| --- | --- |
| [从模型到接口示例](Python端/从模型到接口示例.md) | FastAPI 的 Model → Schema → Service → Router 完整示例 |
| [后端依赖管理说明](Python端/后端依赖管理说明.md) | uv、`pyproject.toml`、`uv.lock` 和依赖管理方式 |
| [数据库迁移说明](Python端/数据库迁移说明.md) | 本地 PostgreSQL、Alembic 首次建库、迁移与排查 |
| [日志配置说明](Python端/日志配置说明.md) | Python 日志格式、开发/生产区分和文件日志 |
| [接口字段命名与 Pydantic 使用规范](Python端/接口字段命名与Pydantic使用规范.md) | snake_case 内部字段、camelCase 接口字段及 Pydantic 使用 |

相关代码目录：[backend](../backend/)

## 推荐阅读顺序

### 第一次接触整个项目

1. [业务需求设计文档](通用/业务需求设计文档.md)
2. [技术架构设计文档](通用/技术架构设计文档.md)
3. [前端接口接入契约](前端/前端接口接入契约.md)
4. [通用业务状态码](通用/通用业务状态码.md)

### 准备开发 NestJS 后端

1. [NestJS 后端基础架构](Node端/NestJS后端基础架构.md)
2. [NestJS 模块与全局鉴权说明](Node端/NestJS模块与全局鉴权说明.md)
3. [NestJS 鉴权与用户模块设计](Node端/NestJS鉴权与用户模块设计.md)
4. [NestJS 开发规范](Node端/NestJS开发规范.md)
5. [NestJS 从模型到接口示例](Node端/NestJS从模型到接口示例.md)
6. [Drizzle ORM 与数据库迁移说明](Node端/DrizzleORM与数据库迁移说明.md)
7. [Pino 日志说明](Node端/Pino日志说明.md)

### 准备开发或维护 FastAPI 后端

1. [从模型到接口示例](Python端/从模型到接口示例.md)
2. [接口字段命名与 Pydantic 使用规范](Python端/接口字段命名与Pydantic使用规范.md)
3. [数据库迁移说明](Python端/数据库迁移说明.md)
4. [日志配置说明](Python端/日志配置说明.md)
5. [后端依赖管理说明](Python端/后端依赖管理说明.md)

## 文档维护约定

新增文档时：

1. 先判断属于 `通用`、`前端`、`Node端`、`Python端` 中哪一类；
2. 放到对应目录，不在 `docs/` 根目录堆文件；
3. 更新本总目录的表格；
4. 如果根 README 需要入口，链接到本文件或对应分类文档；
5. 移动或重命名文档时，同步检查其他文档和代码注释中的链接。
