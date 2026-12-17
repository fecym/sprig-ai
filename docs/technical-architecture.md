# Sprig AI 技术架构设计文档

- 文档版本：v1.1
- 更新日期：2026-12-17
- 技术栈：Vue 3 + TypeScript / FastAPI / PostgreSQL
- 文档状态：初版设计

## 1. 文档目标

本文定义 Sprig AI 第一版的技术架构、工程分层、认证方案、接口规范、异常处理、日志策略和数据模型，作为后续接口设计、数据库迁移和编码实现的统一依据。

核心约束：

1. 前后端代码放在不同目录，独立开发和部署。
2. 前端使用 Vue 3，尽量减少 Pinia 对接口请求和业务逻辑的侵入。
3. 前端 API 请求集中在独立 API 模块中，页面和组件不直接拼接接口地址。
4. 后端使用 Python + FastAPI，并保持清晰的 API、应用、领域和基础设施分层。
5. 使用 JWT 实现统一认证，建立 `user_token` 表管理登录会话和注销能力。
6. 聊天级 AI 人格表统一命名为 `ai_settings`。
7. 前后端统一使用标准响应结构和异常结构。
8. 本地开发环境与生产环境使用不同的日志格式和异常暴露策略。

## 2. 架构原则

### 2.1 模块化单体

第一版采用模块化单体后端，不拆分微服务。用户、认证、会话、消息、AI 配置和 LLM 配置共享一个后端进程和 PostgreSQL 数据库，但在代码层按模块隔离。

后续如果出现独立网关、计费服务或统一身份中心，再基于当前 JWT 和模块边界拆分。

### 2.2 前后端职责边界

- 浏览器只访问 Sprig AI 后端，不直接访问 LLM 厂商。
- 模型 API Key 只保存在后端，前端永远只能看到掩码。
- 人格配置和 LLM 连接配置分离：前者决定“如何表达”，后者决定“调用谁”。
- 聊天历史不保存系统提示词原文作为普通消息；系统提示词由后端动态组装。

### 2.3 单点登录的含义

本文中的 JWT 单点登录指：由统一认证模块签发 JWT，用户登录一次后，使用同一个访问令牌访问全部业务接口和后续受信任的内部服务。

第一版默认允许同一账号在多台设备同时在线，每次登录对应 `user_token` 表中的一条会话记录。若后续要求“同一账号只允许一个在线会话”，可在登录时撤销该用户其他未过期会话，无需改变 JWT 整体方案。

## 3. 总体架构

```text
Vue 3 SPA
  │
  │ HTTPS /api/v1
  │ REST JSON + POST SSE
  ▼
Nginx / Caddy
  │
  ▼
FastAPI 应用
  ├─ API 层
  │    ├─ 认证依赖：校验 JWT、user_token 和用户状态
  │    ├─ 请求校验与响应封装
  │    └─ 全局异常处理
  ├─ 应用层
  │    ├─ AuthService
  │    ├─ LLMConfigService
  │    ├─ ConversationService
  │    ├─ ChatService
  │    └─ AISettingsService
  ├─ 领域层
  │    ├─ 用户与会话规则
  │    ├─ 提示词组装
  │    └─ LLM Gateway 接口
  └─ 基础设施层
       ├─ PostgreSQL / SQLAlchemy Repository
       ├─ JWT 签发与校验
       ├─ 密码哈希与 API Key 加密
       ├─ 结构化日志和请求追踪
       └─ LLM 协议适配器
            ├─ OpenAI Chat Completions
            ├─ OpenAI Responses
            ├─ Anthropic Messages
            └─ Gemini

PostgreSQL
  ├─ users
  ├─ user_token
  ├─ llm_configs
  ├─ conversations
  ├─ ai_settings
  └─ messages
```

## 4. 工程目录

```text
sprig-ai/
├─ frontend/                       # Vue 3 前端工程
├─ backend/                        # FastAPI 后端工程
├─ deploy/                         # Nginx、Docker Compose、部署脚本
├─ docs/
│  ├─ technical-architecture.md
│  └─ business-requirements.md
└─ README.md
```

前后端拥有独立依赖、构建命令和测试命令，不共享运行时代码。

## 5. 前端技术架构

### 5.1 技术选型

| 类别 | 选型 | 说明 |
|---|---|---|
| 框架 | Vue 3 + TypeScript | 组合式 API |
| 构建 | Vite | 开发代理和生产构建 |
| 路由 | Vue Router | 页面路由和登录守卫 |
| 全局状态 | Pinia | 只保存少量跨页面客户端状态 |
| 请求 | 统一 fetch 封装 | REST 与 SSE 使用同一套认证和错误模型 |
| 类型 | OpenAPI 生成类型 | 后端 OpenAPI 为唯一契约来源 |
| UI 组件库 | Naive UI | 提供按钮、表单、弹窗、抽屉、提示等基础组件 |
| 样式 | Tailwind CSS + Scoped SCSS + CSS Variables | 原子类只做辅助，复杂业务使用语义化样式 |
| 原子样式引擎 | Tailwind CSS | 只选一个引擎，不引入 UnoCSS |
| 测试 | Vitest、Vue Test Utils、Playwright | 单元、组件和关键流程测试 |

Markdown 渲染库和表单校验库不改变本文分层，可在实现阶段选择。UI 组件库和样式规范按 5.9 执行。

### 5.2 前端分层

```text
Pages / Feature Components
          │ 只处理展示、表单和用户事件
          ▼
Feature Composables
          │ 管理页面状态、loading、error 和生命周期
          ▼
Feature Services（多步骤业务时使用）
          │ 负责发送消息、消费流、认证恢复等业务流程
          ▼
API Modules
          │ 一个资源一个文件，定义请求方式和 DTO
          ▼
HTTP / SSE Client
          │ 统一 baseURL、Bearer Token、错误转换、重试和 401 刷新
          ▼
Backend API
```

依赖只能向下，禁止反向依赖。

| 层级 | 可以做什么 | 禁止事项 |
|---|---|---|
| Pages / Components | 展示数据、绑定表单、触发用户事件 | 禁止直接请求接口、拼接 URL、保存模型密钥 |
| Composables | 管理功能级响应式状态和页面流程 | 不实现底层请求封装 |
| Services | 编排多步骤业务流程，保持纯 TypeScript | 不依赖组件，不直接操作 DOM |
| API Modules | 定义资源接口、参数和返回类型 | 不保存页面状态，不处理展示逻辑 |
| HTTP / SSE Client | 认证头、错误归一化、刷新、超时、流式解析 | 不了解具体业务资源 |

简单 CRUD 可以在 Composable 中直接调用 API 模块；只有流式聊天、登录恢复、多接口初始化等流程才增加 Feature Service，避免为了每个接口都创建一层空服务。

### 5.3 推荐目录

```text
frontend/
├─ src/
│  ├─ api/
│  │  ├─ http.ts                   # REST 请求、响应解包、ApiError
│  │  ├─ stream.ts                 # POST SSE 请求与事件解析
│  │  ├─ generated/                # OpenAPI 自动生成类型
│  │  ├─ auth.ts
│  │  ├─ users.ts
│  │  ├─ llm-configs.ts
│  │  ├─ conversations.ts
│  │  ├─ ai-settings.ts
│  │  ├─ persona-templates.ts
│  │  └─ messages.ts
│  ├─ features/
│  │  ├─ auth/
│  │  │  ├─ components/
│  │  │  ├─ composables/
│  │  │  ├─ services/
│  │  │  └─ token-manager.ts
│  │  ├─ chat/
│  │  │  ├─ components/
│  │  │  ├─ composables/
│  │  │  ├─ services/
│  │  │  └─ mappers.ts
│  │  ├─ llm-config/
│  │  ├─ ai-settings/
│  │  └─ profile/
│  ├─ pages/
│  │  ├─ LoginPage.vue
│  │  ├─ ChatPage.vue
│  │  ├─ LLMConfigPage.vue
│  │  └─ ProfilePage.vue
│  ├─ stores/
│  │  ├─ session.ts                # 当前用户摘要和认证状态
│  │  └─ ui.ts                     # 主题、侧栏等 UI 偏好
│  ├─ router/
│  ├─ layouts/
│  ├─ components/                  # 跨功能复用组件
│  ├─ composables/                 # 通用 composable
│  ├─ utils/
│  └─ styles/
│     ├─ tokens.css                # 颜色、字体、圆角、间距等变量
│     ├─ base.scss                 # 全局 reset 和基础样式
│     ├─ naive-theme.ts            # Naive UI 主题配置
│     └─ transitions.scss          # 全局过渡和动效
└─ tests/
```

### 5.4 API 模块职责

每个业务资源对应一个独立 API 文件：

| 文件 | 对应接口 |
|---|---|
| `api/auth.ts` | 注册、登录、刷新令牌、退出、当前用户 |
| `api/users.ts` | 用户资料 |
| `api/llm-configs.ts` | LLM 配置增删改查、启停、连接测试 |
| `api/conversations.ts` | 会话列表、详情、创建、重命名、删除 |
| `api/ai-settings.ts` | 会话 AI 人格配置、恢复默认 |
| `api/persona-templates.ts` | 内置性格模板 |
| `api/messages.ts` | 消息历史、发送消息、取消生成、SSE 消费 |

API 文件只负责：

1. 指定 HTTP 方法、路径和参数。
2. 使用 OpenAPI 生成的后端 DTO 类型。
3. 调用 `http.ts` 或 `stream.ts`。

统一前缀 `/api/v1` 只在 HTTP 客户端配置一次，不散落在页面或组件中。

### 5.5 状态管理边界

Pinia 只保存：

- 当前用户基础信息。
- 是否已恢复登录态。
- 主题、侧栏状态等 UI 偏好。

以下数据不进入 Pinia：

- 会话列表和消息列表。
- 流式回复中的临时内容。
- LLM 配置列表和编辑表单。
- AI 人格设置表单。
- 单个请求的 loading、error 和分页状态。

这些数据由页面级 Composable 管理，离开页面后释放，重新进入页面时从后端重新获取。

Pinia Store 不导入 API 模块。接口数据由 Service 或 Composable 获取后，再将需要跨页面共享的数据写入 Store。

### 5.6 JWT 前端处理

- `access_token` 只保存在内存中的 `token-manager.ts`，不写入 localStorage 或 sessionStorage。
- `refresh_token` 由后端通过 `HttpOnly + Secure + SameSite` Cookie 保存，JavaScript 不可读取。
- 普通业务请求由 `http.ts` 自动添加 `Authorization: Bearer <access_token>`。
- 页面刷新后，应用启动流程先调用刷新接口恢复 access token 和当前用户信息。
- 收到 401 且错误码为 token 过期时，由认证服务发起单飞刷新，刷新成功后重放原请求一次；刷新失败则清空会话并跳转登录页。
- HTTP 客户端不直接导入 Router 或 Pinia。认证过期时通过应用启动时注册的回调通知上层，避免循环依赖。

### 5.7 前端响应与异常约定

`http.ts` 校验 HTTP 状态和响应体中的 `status_code`，遵循以下规则：

- 成功响应：向业务层返回 `data`；需要提示时同时返回 `message` 和 `request_id`。
- 失败响应：统一抛出 `ApiError`，包含 `status_code`、`error.code`、`message`、`error.details`、`request_id`。
- 用户界面只展示后端提供的可读 `message`，不直接展示堆栈或原始厂商错误。
- 生产环境发生未知错误时，界面显示“操作失败”类提示，并附带或记录 `request_id`。
- 流式回复的终止错误事件使用和普通异常相同的字段结构，由 `stream.ts` 转为同一个 `ApiError`。

### 5.8 SSE 流式处理

发送消息使用 `POST /api/v1/conversations/{id}/messages`，请求头 `Accept: text/event-stream`。采用 POST SSE，因为消息内容不能安全地放在 GET 查询参数中。

统一事件：

- `message.started`
- `message.delta`
- `message.usage`
- `message.completed`
- `message.failed`

`stream.ts` 只负责读取和解析 SSE 帧；聊天 Service 负责把增量内容写入当前消息的临时状态。停止生成通过 `AbortController` 中断请求并通知服务端取消上游调用。

第一版刷新页面后重新加载持久化消息，不实现跨页面流式恢复。

### 5.9 UI 框架与样式规范

#### 5.9.1 选型

- **基础组件库使用 Naive UI**，负责按钮、输入框、表单、弹窗、抽屉、下拉框、消息提示、确认框、表格、分页、骨架屏等标准控件。
- **Tailwind CSS 作为辅助样式工具**，只处理页面布局、响应式、简单间距和对齐。
- **复杂业务样式使用 Scoped SCSS 和语义化类名**，例如聊天消息、消息气泡、输入区、流式状态和 Markdown 内容。
- **不引入 UnoCSS**。Tailwind CSS 和 UnoCSS 只选一个，避免两套原子样式引擎、配置和设计变量并存。
- Markdown 渲染库和表单校验库独立选择，不替代 Naive UI 和上述样式分层。

#### 5.9.2 三层样式职责

| 场景 | 使用方式 |
|---|---|
| 按钮、输入框、表单、弹窗、抽屉、下拉框、提示 | 优先使用 Naive UI 组件及组件属性 |
| 页面布局、Flex/Grid、间距、响应式显隐 | 使用 Tailwind CSS |
| 聊天消息、气泡、输入区、流式光标、Markdown 内容 | 语义化类名 + Scoped SCSS |
| 动画、伪元素、滚动条、复杂状态组合 | Scoped SCSS |
| 全局颜色、圆角、阴影、字体和主题 | CSS Variables + Naive UI `themeOverrides` |

Naive UI 不负责聊天页面所有视觉，Tailwind 也不作为唯一或主要样式方案，三者在各自边界内使用。

#### 5.9.3 Tailwind CSS 使用边界

允许用于：

- 页面和区域布局，例如 Flex、Grid、对齐和换行。
- 简单的间距、宽高和响应式显隐。
- 一次性容器的少量布局调整。
- 极少量简单视觉辅助。

不应用作主要写法：

- 聊天消息、消息气泡和消息状态。
- Markdown 排版和流式生成动画。
- 表单整体结构和复杂交互状态。
- 带业务语义、需要多处复用的组件样式。
- Naive UI 组件内部样式覆盖。

约束：

- 如果一个元素同时堆叠大量布局、颜色、边框、阴影和多个响应式/交互状态，应提取为业务组件或语义化类名。一个普通元素超过约 8 个工具类即可作为代码评审信号，不需要机械执行，但必须保证模板可读。
- 禁止把 `w-[372px]`、`text-[#1f2937]`、`mt-[13px]` 等任意值作为常规写法；只有确实无法映射到设计变量时才允许少量使用并说明原因。
- 禁止用大量 `!important` 解决样式覆盖。
- 不把 Tailwind 的 `@apply` 当作主要 SCSS 方案，避免把一长串原子类转移到样式文件中继续堆叠。
- 同一业务规则出现三次以上时，应提取为语义化组件类或独立组件，不在多个模板中复制工具类组合。

#### 5.9.4 语义化 SCSS 规范

业务组件默认使用 `<style scoped lang="scss">`，类名表达业务语义，而不是表达视觉原子属性。

聊天消息可以使用：

- `chat-message`
- `chat-message--user`
- `chat-message--assistant`
- `chat-message__content`
- `chat-message__status`

而不是在模板中堆叠完整的气泡边框、圆角、阴影和字号。语义化样式还应覆盖：

- 流式光标和生成中的状态切换。
- 长文本折行、Markdown 排版和代码块。
- 用户停止生成、失败和重试状态。
- 输入框、发送按钮和快捷键区域组合。
- 不同屏幕宽度下的聊天区域布局。

SCSS 使用约束：

- 默认使用 Scoped Style，避免污染其他功能页面。
- 组件名称作为类名前缀，必要时采用 BEM 风格，但不过度嵌套。
- 颜色、圆角、阴影、字体和间距引用统一变量，不写死零散设计值。
- 全局样式只包含 reset、基础排版、主题和动效，不放置具体页面样式。
- 禁止用 `:deep()` 大面积穿透 Naive UI 内部结构；少量必要覆盖集中到主题或全局样式文件并说明原因。
- 不为不同状态复制整段 CSS，应通过修饰类或状态类组合。

#### 5.9.5 Naive UI 集成规则

- 标准控件直接使用 Naive UI，不重复封装 `BaseButton`、`BaseInput`、`BaseModal` 之类组件。
- 只有包含业务语义且多处复用时才封装，例如 `ModelSelector`、`PersonaTemplatePicker`、`ConversationListItem`。
- 不通过在外层叠加大量 Tailwind 颜色、边框和圆角来改造 Naive UI 组件；优先使用组件自身的尺寸、状态、插槽和主题能力。
- 全局主题通过 `NConfigProvider` 的 `themeOverrides` 统一配置，不分散到各页面。
- 颜色、圆角、阴影和字体等设计值应有统一来源，Tailwind 主题、CSS Variables 和 Naive UI 主题不得各自维护一套互不一致的值。
- Tailwind 的 Preflight 必须关闭或只保留可控的最小 reset，避免重置 Naive UI 的按钮、输入框、表单和弹窗默认样式。
- 全局基础样式由 `styles/base.scss` 管理，组件库样式与工具类不得互相覆盖。
- 暗色模式通过 Naive UI 主题能力、CSS Variables 和统一主题配置实现，不在业务页面零散编写 `dark:` 变体。

#### 5.9.6 推荐示例

以下写法适合 Tailwind，因为只表达简单布局：

```text
flex items-center gap-2
grid grid-cols-[280px_1fr]
hidden lg:block
```

以下场景应使用语义化类名和 Scoped SCSS，而不是在模板中写大量工具类：

```text
chat-message chat-message--assistant
chat-message__content
chat-composer
chat-composer__input
ai-settings-section
llm-config-form
```

#### 5.9.7 样式验收标准

- 页面模板不出现成片重复的原子类组合。
- 聊天消息、输入区和设置面板具有清晰的语义化样式。
- 基础控件行为一致，Naive UI 默认样式未被 Preflight 或全局样式破坏。
- 主题色、圆角和间距修改可以通过集中配置完成。
- 移动端适配不依赖在业务模板中堆叠大量响应式前缀。
- 新增页面不需要再引入新的样式体系或第二个原子样式引擎。

## 6. 后端技术架构

### 6.1 技术选型

| 类别 | 选型 | 说明 |
|---|---|---|
| 语言 | Python 3.12+ | 异步优先 |
| Web 框架 | FastAPI | 自动生成 OpenAPI |
| 数据校验 | Pydantic v2 | API Schema 与配置模型 |
| ORM | SQLAlchemy 2.x Async | 异步数据库访问 |
| 驱动 | asyncpg | PostgreSQL 异步驱动 |
| 迁移 | Alembic | 所有结构变更必须迁移 |
| HTTP 客户端 | httpx | 异步调用 LLM，支持流式响应 |
| 密码 | Argon2id | 不保存明文或可逆密码 |
| 密码学 | 服务端主密钥 + AEAD | API Key 加密存储 |
| 测试 | pytest、pytest-asyncio | 单元、集成、API 测试 |

### 6.2 后端分层

```text
API 层
  └─ Request Schema、Router、Depends、Response Schema、SSE 输出

Application 层
  └─ 用例编排、所有权校验、事务边界、调用 Repository 和 LLM Gateway

Domain 层
  └─ 实体、枚举、规则、提示词模板、Gateway/Repository 接口

Infrastructure 层
  └─ SQLAlchemy、PostgreSQL Repository、JWT、加密、LLM 适配器、日志

Core
  └─ 环境配置、异常定义、日志、请求上下文、中间件
```

依赖方向：

```text
api → application → domain
             ↑
infrastructure 实现 application/domain 定义的接口
```

约束：

- Router 不直接访问数据库，不直接调用 httpx。
- Service 不依赖 FastAPI Request、Response。
- Domain 不依赖 SQLAlchemy 和具体 LLM SDK。
- Repository 隔离 SQL 和 ORM。
- API Schema 与 ORM 模型分离，ORM 对象不直接返回给前端。
- LLM 调用不放在数据库长事务内。

### 6.3 推荐目录

```text
backend/
├─ app/
│  ├─ main.py                      # 应用工厂、生命周期、中间件注册
│  ├─ core/
│  │  ├─ config.py                 # APP_ENV、JWT、数据库、日志配置
│  │  ├─ exceptions.py             # 业务异常基类和错误码
│  │  ├─ logging.py                # 本地/生产日志配置
│  │  ├─ middleware.py             # request_id、访问日志
│  │  └─ responses.py              # 统一响应封装
│  ├─ api/
│  │  ├─ deps.py                   # 当前用户、Service 依赖
│  │  ├─ exception_handlers.py     # 全局异常处理器
│  │  ├─ schemas/
│  │  │  ├─ common.py              # 统一响应与异常模型
│  │  │  ├─ auth.py
│  │  │  ├─ llm_config.py
│  │  │  ├─ conversation.py
│  │  │  ├─ ai_settings.py
│  │  │  └─ message.py
│  │  └─ v1/
│  │     ├─ auth.py
│  │     ├─ users.py
│  │     ├─ llm_configs.py
│  │     ├─ conversations.py
│  │     ├─ ai_settings.py
│  │     ├─ persona_templates.py
│  │     └─ messages.py
│  ├─ application/
│  │  ├─ ports/
│  │  │  ├─ repositories.py
│  │  │  └─ llm_gateway.py
│  │  └─ services/
│  │     ├─ auth_service.py
│  │     ├─ user_service.py
│  │     ├─ llm_config_service.py
│  │     ├─ conversation_service.py
│  │     ├─ ai_settings_service.py
│  │     └─ chat_service.py
│  ├─ domain/
│  │  ├─ entities.py
│  │  ├─ enums.py
│  │  ├─ policies.py
│  │  ├─ prompts/
│  │  │  ├─ builder.py
│  │  │  └─ templates.py
│  │  └─ llm_types.py              # 统一请求、事件、用量和错误
│  └─ infrastructure/
│     ├─ db/
│     │  ├─ session.py
│     │  ├─ models/
│     │  └─ repositories/
│     ├─ security/
│     │  ├─ jwt.py
│     │  ├─ password.py
│     │  └─ encryption.py
│     ├─ llm/
│     │  ├─ gateway.py
│     │  └─ adapters/
│     └─ logging/
├─ alembic/
├─ tests/
│  ├─ unit/
│  ├─ integration/
│  └─ api/
└─ pyproject.toml
```

`prompt_builder` 保持纯函数式或纯领域对象实现，不访问数据库、网络或环境变量，便于单元测试。

### 6.4 请求处理链

```text
Request
  → Request ID 中间件
  → 访问日志中间件
  → FastAPI Router
  → 参数校验
  → 认证依赖：JWT + user_token + 用户状态
  → Application Service
  → Repository / LLM Gateway
  → 统一成功响应或业务异常
  → 全局异常处理器
  → 响应对应 HTTP 状态码和标准响应体
```

## 7. JWT 单点登录设计

### 7.1 令牌组成

一次登录签发：

- **Access Token**：JWT，默认有效期 30 分钟，用于访问业务接口。
- **Refresh Token**：JWT，默认有效期 7 天，仅用于刷新 access token，通过 HttpOnly Cookie 传递。

两者使用不同 `token_type`，服务端校验时禁止互换。有效期通过环境配置调整。

Access Token 建议声明：

| Claim | 含义 |
|---|---|
| `iss` | 签发方，例如 `sprig-ai` |
| `aud` | 允许的客户端或服务标识 |
| `sub` | 用户 ID |
| `sid` | `user_token.id`，对应登录会话 |
| `jti` | 当前 JWT 唯一标识 |
| `token_type` | `access` 或 `refresh` |
| `iat` / `nbf` / `exp` | 签发、生效和过期时间 |

JWT 中不放置手机号、密码、API Key、提示词或其他敏感信息。

### 7.2 `user_token` 表的职责

`user_token` 表示一次登录会话，不是普通业务数据。每次登录插入一条记录：

- `id` 即 JWT 中的 `sid`。
- 保存用户 ID、刷新令牌哈希、客户端信息、签发时间、过期时间和注销状态。
- 不保存 access token 或 refresh token 明文。
- 被撤销的记录保留用于审计，超过保留期后清理。
- 默认允许同一用户有多条有效记录，对应多设备登录。

### 7.3 登录和刷新流程

1. 用户使用用户名或手机号加密码登录。
2. 后端校验密码和用户状态。
3. 创建 `user_token` 记录。
4. 签发 access token 和 refresh token。
5. access token 通过响应体返回，refresh token 写入 HttpOnly Cookie。
6. 后续业务请求携带 `Authorization: Bearer <access_token>`。

每次业务请求的校验顺序：

1. 提取 Bearer Token。
2. 校验 JWT 签名、`iss`、`aud`、`exp`、`nbf` 和 `token_type=access`。
3. 根据 `sid` 查询 `user_token`，确认未吊销且未过期。
4. 根据 `sub` 加载用户，确认用户状态正常。
5. 将当前用户写入请求上下文，供 Service 校验资源所有权。

即使 access token 本身没有过期，只要 `user_token` 已吊销，请求仍然失效，从而支持立即退出登录和封禁用户。

刷新流程：

1. 前端提交 refresh Cookie。
2. 后端验证 refresh JWT 签名和类型。
3. 校验对应 `user_token` 未吊销、未过期，且刷新令牌哈希匹配。
4. 签发新的 access token。
5. 返回新 access token、过期时间和当前用户摘要。

第一版 refresh token 在有效期内不轮换；后续需要更高安全级别时，再增加刷新轮换和重放检测。

### 7.4 退出登录

- 普通退出：吊销当前 `sid`，清除 refresh Cookie。
- 退出全部设备：吊销该用户全部未吊销 `user_token`。
- 修改密码、账号禁用时主动吊销全部会话。

### 7.5 签名算法和密钥

推荐使用 `RS256` 或 `ES256` 非对称签名，并提供 JWKS 公钥端点，便于后续多个内部服务共享登录状态。私钥只能存储在环境变量或密钥管理服务中，不进入仓库。

密钥包含 `kid`，支持至少两把密钥平滑轮换。开发和测试环境使用独立密钥，禁止与生产共享。

当前单体中业务接口会校验 `user_token`；未来独立服务若只做本地 JWT 验签，需要额外设计令牌吊销同步或 introspection 机制，不能假定本地验签可以实现即时注销。

## 8. 统一响应与异常规范

### 8.1 总体原则

- HTTP 状态码始终表达真实协议结果，不能用 HTTP 200 包装业务失败。
- 统一封装适用于全部 `/api/v1` 业务 JSON 接口；SSE、静态文件和 JWKS 公钥接口按其协议返回。
- 响应体 `status_code` 必须和 HTTP 状态码一致。
- 成功时 `data` 为业务结果，`error` 为 `null`。
- 失败时 `data` 为 `null`，`error` 包含稳定错误码和可选安全详情。
- `message` 为可直接展示给用户的文本。
- `error.code` 为前后端分支判断的稳定机器码，不使用中文作为判断条件。
- 每个响应都包含 `request_id`，并同时写入 `X-Request-ID` 响应头。

### 8.2 成功响应

```json
{
  "status_code": 200,
  "message": "success",
  "data": {
    "id": "0194f2c0-0000-7000-8000-000000000001"
  },
  "error": null,
  "request_id": "req_0194f2c000007000800000000001"
}
```

创建成功可使用 HTTP 201，对应 `status_code` 也为 201。列表接口的 `data` 使用 `items` 和 `next_cursor`，不在顶层混入分页字段。

### 8.3 异常响应

```json
{
  "status_code": 422,
  "message": "请求参数校验失败",
  "data": null,
  "error": {
    "code": "VALIDATION_ERROR",
    "details": [
      {
        "field": "phone",
        "message": "手机号格式不正确"
      }
    ]
  },
  "request_id": "req_0194f2c000007000800000000002"
}
```

后端需要建立统一异常体系，至少覆盖：

| 场景 | HTTP 状态码 | 错误码示例 |
|---|---|---|
| 请求参数错误 | 422 | `VALIDATION_ERROR` |
| 用户名或密码错误 | 401 | `AUTH_INVALID_CREDENTIALS` |
| Access Token 无效或过期 | 401 | `AUTH_TOKEN_INVALID`、`AUTH_TOKEN_EXPIRED` |
| 会话已注销 | 401 | `AUTH_SESSION_REVOKED` |
| 无权访问 | 403 | `FORBIDDEN` |
| 资源不存在 | 404 | `RESOURCE_NOT_FOUND` |
| 资源冲突 | 409 | `RESOURCE_CONFLICT` |
| 请求过于频繁 | 429 | `RATE_LIMITED` |
| LLM 配置不可用 | 422 | `LLM_CONFIG_INVALID` |
| LLM 上游错误 | 502 | `LLM_UPSTREAM_ERROR` |
| LLM 上游超时 | 504 | `LLM_UPSTREAM_TIMEOUT` |
| 服务器内部错误 | 500 | `INTERNAL_ERROR` |

访问其他用户的资源时统一返回 404，避免通过 403/404 差异枚举资源 ID。

### 8.4 本地异常调试信息

当 `APP_ENV=local` 且发生未处理异常时，响应可以在标准字段外增加 `debug`：

```json
{
  "status_code": 500,
  "message": "服务器内部错误",
  "data": null,
  "error": {
    "code": "INTERNAL_ERROR",
    "details": null
  },
  "request_id": "req_0194f2c000007000800000000003",
  "debug": {
    "exception_type": "RuntimeError",
    "exception_message": "database connection failed",
    "traceback": "完整堆栈"
  }
}
```

规则：

- `debug` 只在本地开发环境出现，生产环境必须移除。
- 即使本地返回完整堆栈，也必须过滤密码、JWT、API Key、Authorization 和其他密钥。
- 前端类型可将 `debug` 声明为可选字段，但业务 UI 不读取也不展示它。
- 已知业务异常和参数校验异常仍返回结构化 `error.details`，不要求使用 `debug`。

### 8.5 生产异常响应

生产环境对未处理异常只返回通用消息和 `request_id`，完整堆栈只进入服务端错误日志。禁止返回数据库语句、连接串、文件路径、第三方原始响应体、堆栈信息和内部服务地址。

### 8.6 SSE 异常响应

SSE 开始前的错误仍返回普通 HTTP 异常响应。流已经建立后，HTTP 状态码已经固定，模型相关异常通过 `message.failed` 事件发送，事件数据中的 `status_code`、`message`、`data`、`error`、`request_id` 结构与普通响应保持一致：

```text
event: message.failed
data: {"status_code":502,"message":"AI 服务暂时不可用，请稍后重试","data":null,"error":{"code":"LLM_UPSTREAM_ERROR","details":null},"request_id":"req_..."}
```

### 8.7 前后端异常处理一致性

后端：

1. 所有成功响应由统一响应工具生成。
2. 业务代码只抛出领域或应用异常，不手写零散 JSON 错误。
3. 全局异常处理器统一转换参数校验异常、认证异常、业务异常和未知异常。
4. OpenAPI 中所有业务接口声明统一响应模型和常见错误响应。

前端：

1. `http.ts` 统一解包成功 `data`，统一将失败响应转换为 `ApiError`。
2. 401 token 过期先单飞刷新并重试一次，refresh 失败后退出登录状态。
3. 业务代码只处理错误码和可读消息，不直接解析原始 HTTP 错误。
4. 流式请求的异常事件与普通异常使用同一个 `ApiError` 模型。
5. 全局只保留一种错误提示组件或提示服务，避免各页面重复实现。

## 9. 日志与环境策略

### 9.1 环境划分

通过 `APP_ENV` 区分：

- `local`：本地开发。
- `test`：自动化测试。
- `staging`：预发布，采用生产日志和异常策略。
- `production`：生产环境。

日志行为由环境和配置共同决定。生产环境启动时必须强制关闭调试异常响应。

### 9.2 本地开发日志

- 输出到控制台，使用易读文本格式。
- 默认日志级别 `DEBUG`。
- 记录请求方法、路径、状态码、耗时和 `request_id`。
- 未处理异常输出完整堆栈。
- 未处理异常响应包含 `debug` 字段，满足本地完整排查需要。
- 测试快速失败和数据库操作时便于定位问题。

即使是本地环境，也不能打印用户密码、完整 JWT、Authorization 头、LLM API Key 或解密后的密钥。

### 9.3 生产环境日志

- 使用单行 JSON 格式输出到 stdout，由容器平台或日志系统收集。
- 时间统一使用 UTC ISO 8601。
- 默认日志级别 `INFO`，异常使用 `ERROR`，可配置。
- 每条请求日志包含：时间、级别、服务名、环境、`request_id`、方法、路径、状态码、耗时、日志来源。
- 已认证请求可以记录 `user_id`，但不记录 access token。
- 未处理异常在服务端日志记录完整堆栈，响应只返回 `INTERNAL_ERROR` 和 `request_id`。
- LLM 调用记录 provider、protocol、model、耗时、token 用量、状态和上游错误分类。
- 默认不记录完整聊天正文、系统提示词、请求体、响应体、API Key 和 Authorization。
- 日志过滤器和序列化器统一屏蔽 `password`、`token`、`api_key`、`authorization`、`cookie` 等敏感字段。

### 9.4 请求追踪

请求 ID 中间件负责：

1. 优先使用上游传入且格式合法的 `X-Request-ID`，否则生成新的请求 ID。
2. 将请求 ID 写入日志上下文。
3. 在响应头和响应体 `request_id` 中返回同一个值。
4. 前端发生异常时记录该 ID，便于根据日志定位。

## 10. 数据模型设计

所有主键使用 UUID，时间字段使用带时区的 PostgreSQL `timestamptz`，数据库结构由 Alembic 管理。

### 10.1 `users`

| 字段 | 类型 | 约束与说明 |
|---|---|---|
| `id` | UUID | 主键 |
| `username` | varchar(50) | 可空，规范化后唯一 |
| `phone` | varchar(20) | 可空，转换为 E.164 后唯一 |
| `password_hash` | varchar | Argon2id 哈希 |
| `display_name` | varchar(50) | 展示名称 |
| `avatar_url` | varchar | 可空 |
| `status` | varchar | `active / disabled` |
| `created_at` | timestamptz | 创建时间 |
| `updated_at` | timestamptz | 更新时间 |

约束：`username` 和 `phone` 至少存在一个；用户名和手机号都做规范化，避免同一标识因大小写、空格或格式差异重复注册。

### 10.2 `user_token`

| 字段 | 类型 | 约束与说明 |
|---|---|---|
| `id` | UUID | 主键，即 JWT 中的 `sid` |
| `user_id` | UUID | 外键 `users.id` |
| `refresh_token_hash` | varchar | 刷新令牌哈希，唯一 |
| `refresh_jti` | varchar | 刷新令牌唯一标识，唯一 |
| `client_id` | varchar | 客户端标识，Web 第一版固定值 |
| `ip_address` | inet | 可空，登录来源 |
| `user_agent` | text | 可空，设备信息 |
| `issued_at` | timestamptz | 会话签发时间 |
| `refresh_expires_at` | timestamptz | 刷新令牌过期时间 |
| `last_used_at` | timestamptz | 最近一次有效访问或刷新时间 |
| `revoked_at` | timestamptz | 可空，吊销时间 |
| `revoke_reason` | varchar | 可空，如 logout、password_changed |
| `created_at` | timestamptz | 创建时间 |
| `updated_at` | timestamptz | 更新时间 |

索引：

- `user_id` 普通索引，用于查询和批量吊销用户会话。
- `refresh_jti`、`refresh_token_hash` 唯一索引。
- 活跃会话常用查询建立 `user_id + revoked_at + refresh_expires_at` 组合索引。

### 10.3 `llm_configs`

| 字段 | 类型 | 约束与说明 |
|---|---|---|
| `id` | UUID | 主键 |
| `user_id` | UUID | 所属用户 |
| `name` | varchar(100) | 用户自定义名称 |
| `protocol` | varchar | 响应协议枚举 |
| `base_url` | text | 服务根地址 |
| `api_key_ciphertext` | bytea | API Key 密文 |
| `api_key_nonce` | bytea | 加密随机数 |
| `api_key_key_version` | varchar | 主密钥版本 |
| `api_key_last4` | varchar(4) | 仅用于展示 |
| `model` | varchar | 模型名称 |
| `default_params` | jsonb | 温度、最大输出等参数 |
| `max_context_tokens` | integer | 可空，上下文预算 |
| `is_default` | boolean | 是否为用户默认配置 |
| `enabled` | boolean | 是否可被新会话选择 |
| `last_test_at` | timestamptz | 最近测试时间 |
| `last_test_status` | varchar | 最近测试结果 |
| `created_at` | timestamptz | 创建时间 |
| `updated_at` | timestamptz | 更新时间 |

安全约束：

- `api_key_ciphertext` 使用 AEAD 加密，建议将 `user_id` 和配置 ID 作为附加认证数据。
- 接口只返回 `api_key_last4`，永远不返回密文或明文。
- 同一用户最多一个 `is_default=true` 且启用的配置。

### 10.4 `conversations`

| 字段 | 类型 | 约束与说明 |
|---|---|---|
| `id` | UUID | 主键 |
| `user_id` | UUID | 所属用户 |
| `title` | varchar(100) | 默认由首条用户消息截取，可修改 |
| `llm_config_id` | UUID | 可空，当前使用的 LLM 配置；为空时禁止发送消息并引导配置模型 |
| `last_message_at` | timestamptz | 会话排序时间 |
| `archived_at` | timestamptz | 可空，后续归档功能预留 |
| `created_at` | timestamptz | 创建时间 |
| `updated_at` | timestamptz | 更新时间 |

索引：`user_id + last_message_at` 用于会话列表排序。

### 10.5 `ai_settings`

该表即原 `chat_ai_settings`，在数据库、模型、接口和文档中统一命名为 `ai_settings`。

| 字段 | 类型 | 约束与说明 |
|---|---|---|
| `id` | UUID | 主键 |
| `conversation_id` | UUID | 外键，唯一，一个会话一条配置 |
| `ai_name` | varchar(30) | AI 自称 |
| `user_alias` | varchar(30) | AI 对用户的称呼 |
| `persona_key` | varchar | 性格模板 key |
| `persona_version` | integer | 模板版本 |
| `extra_instructions` | text | 自定义补充指令，限长 |
| `created_at` | timestamptz | 创建时间 |
| `updated_at` | timestamptz | 更新时间 |

修改 `ai_settings` 只影响当前会话的下一次生成，不修改历史消息。每条助手消息的元数据中保存当时的人格配置快照和模板版本。

### 10.6 `messages`

| 字段 | 类型 | 约束与说明 |
|---|---|---|
| `id` | UUID | 主键 |
| `conversation_id` | UUID | 所属会话 |
| `seq` | bigint | 会话内严格递增序号 |
| `role` | varchar | `user / assistant` |
| `content` | text | 消息正文 |
| `status` | varchar | `pending / streaming / completed / failed / canceled / interrupted` |
| `reply_to_id` | UUID | 可空，助手消息对应的用户消息 |
| `client_message_id` | varchar | 用户消息幂等 ID，可空 |
| `metadata` | jsonb | 模型、模板版本、配置快照、用量、结束原因 |
| `created_at` | timestamptz | 创建时间 |
| `completed_at` | timestamptz | 完成时间 |

唯一约束和索引：

- `(conversation_id, seq)` 唯一索引，保证消息顺序。
- `(conversation_id, client_message_id)` 部分唯一索引，防止重复发送。
- `(conversation_id, created_at)` 辅助查询。

`metadata` 中不能包含 API Key、Authorization、完整系统密钥配置或敏感凭证。

### 10.7 事务边界

发送消息时：

1. 短事务中完成幂等检查、保存用户消息、创建助手占位消息和更新会话时间。
2. 提交事务，释放数据库连接。
3. 在事务之外组装提示词并调用 LLM 流式接口。
4. 生成完成、失败或取消后，再开启短事务更新助手消息。
5. 不允许多个请求同时为同一个会话生成回复。

删除策略：

- 删除会话时同步删除其 `ai_settings` 和消息。
- 被会话引用的 LLM 配置优先停用而不是物理删除；没有历史引用时允许删除并清除密钥。
- 删除用户或密钥时执行安全清理。

## 11. LLM Gateway

### 11.1 统一接口

应用层通过统一的 LLM Gateway 发起请求，输入为：

- 系统提示词。
- 标准化对话历史。
- 模型和生成参数。
- 取消信号和超时配置。

输出为标准化事件：

- 文本增量。
- 用量信息。
- 完成原因。
- 分类后的错误。

适配器分别处理：

- URL 路径和请求格式。
- 鉴权头。
- 系统提示词位置。
- 流式响应解析。
- `finish_reason`、usage 和错误格式转换。
- 协议特有的参数差异。

### 11.2 重试与取消

- 用户重试时复用原助手消息和其对应的用户消息，清空旧部分内容后重新生成，不新增重复的用户消息。

- 首次返回内容前允许有限重试，仅针对可恢复的网络错误和限流错误。
- 已经产生文本增量后不自动重试，避免重复输出。
- 客户端取消时，通过取消信号终止上游请求。
- 流式写入与异常处理必须在 `finally` 中保证消息状态被更新。
- 服务端进程异常遗留的 `streaming` 消息在启动时标记为 `interrupted`。

### 11.3 安全

- 自定义 `base_url` 必须校验协议和主机地址，阻止环回、私网、链路本地和云元数据地址。
- 多用户生产环境优先使用固定出口代理或允许域名清单。
- 厂商原始错误只写入受控服务端日志，不直接暴露给用户。
- API Key 只在发起调用前解密，不进入提示词、消息元数据或日志。

## 12. API 路由规划

统一前缀为 `/api/v1`。

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| POST | `/auth/register` | 否 | 注册 |
| POST | `/auth/login` | 否 | 登录并签发令牌 |
| POST | `/auth/refresh` | Refresh Cookie | 刷新 access token |
| POST | `/auth/logout` | 是 | 吊销当前会话 |
| POST | `/auth/logout-all` | 是 | 吊销全部会话 |
| GET | `/auth/me` | 是 | 当前用户信息 |
| GET | `/.well-known/jwks.json` | 否 | JWT 公钥 |
| GET | `/persona-templates` | 是 | 内置性格模板 |
| GET/POST | `/llm-configs` | 是 | 配置列表、创建 |
| GET/PATCH/DELETE | `/llm-configs/{id}` | 是 | 配置详情、修改、删除 |
| POST | `/llm-configs/{id}/test` | 是 | 测试连接 |
| GET/POST | `/conversations` | 是 | 会话列表、创建 |
| GET/PATCH/DELETE | `/conversations/{id}` | 是 | 会话详情、修改、删除 |
| GET/PATCH | `/conversations/{id}/ai-settings` | 是 | 查询、修改人格配置 |
| POST | `/conversations/{id}/ai-settings/reset` | 是 | 恢复默认人格 |
| GET | `/conversations/{id}/messages` | 是 | 分页加载历史 |
| POST | `/conversations/{id}/messages` | 是 | 发送并返回 SSE 流 |
| POST | `/conversations/{id}/messages/{message_id}/cancel` | 是 | 停止生成 |
| POST | `/conversations/{id}/messages/{message_id}/retry` | 是 | 重试失败、取消或中断的助手消息 |

接口实现遵循：

- 所有业务资源查询都必须带当前用户所有权条件。
- 分页使用游标分页，避免消息和会话列表因新增数据造成偏移。
- OpenAPI 是前后端类型契约。
- 流式接口不放进普通 JSON 响应模型，但事件类型在后端 Schema 和前端类型中都有明确定义。

## 13. 部署结构

### 13.1 本地开发

```text
Vite Dev Server :5173
  │ /api → proxy
  ▼
FastAPI :8000
  ▼
PostgreSQL :5432
```

- 使用 Docker Compose 启动 PostgreSQL，必要时同时启动后端。
- 前端通过 Vite 代理访问后端，避免开发环境跨域。
- 后端以 `APP_ENV=local` 启动，控制台输出完整日志和本地异常调试信息。

### 13.2 生产环境

```text
浏览器
  ▼
Nginx / Caddy
  ├─ /        → frontend/dist 静态资源
  ├─ /api/    → FastAPI
  └─ /.well-known/jwks.json → FastAPI
                 ▼
             PostgreSQL
                 ▼
             外部 LLM
```

反向代理要求：

- 对 SSE 路径关闭响应缓冲。
- 设置足够的读取超时和保持连接时间。
- 启用 HTTPS，Forwarded 头只信任受控代理。
- 前端静态资源和后端 API 使用同一站点域名，减少 CORS 和 Cookie 复杂度。
- 生产环境使用 `APP_ENV=production` 和 JSON 日志。

第一版不需要 Redis、消息队列、Celery 或独立网关。出现跨实例限流、验证码、异步摘要和后台任务后，再按需求引入。

## 14. 测试与质量保障

### 14.1 后端测试

- 单元测试：提示词组装、JWT 声明校验、错误映射、LLM 响应标准化。
- 集成测试：Repository、事务、唯一约束、Alembic 迁移、`user_token` 吊销。
- API 测试：登录刷新、越权访问、统一响应结构、异常状态码、SSE 事件顺序。
- LLM 适配器测试：使用模拟 HTTP 服务覆盖流式响应、超时、限流和异常格式。

### 14.2 前端测试

- 单元测试：`http.ts` 解包和异常转换、token 刷新单飞、SSE 解析。
- 组件测试：AI 设置表单、LLM 配置表单、错误提示、空状态。
- E2E：注册登录、刷新令牌、创建 LLM 配置、发送消息、停止生成、退出登录。

### 14.3 静态检查

- 前端：ESLint、Prettier、Stylelint、TypeScript 类型检查，以及 Tailwind 任意值和原子类堆叠的代码评审检查。
- 后端：Ruff、mypy 或 pyright、Alembic 迁移检查。
- CI 中校验 OpenAPI 生成类型与后端实现一致，禁止手改生成文件。

## 15. 关键架构红线

1. 组件中不出现接口路径、`fetch` 调用和业务 URL 拼接。
2. Pinia Store 不导入 API 模块，不承担聊天数据和 LLM 配置请求。
3. 后端 Router 不直接写 SQL，不直接调用 httpx。
4. JWT 不保存敏感信息，服务端不保存 token 明文。
5. 业务接口不能只验 JWT 签名而忽略 `user_token` 吊销状态。
6. 不能出现 HTTP 200 包装业务失败的响应。
7. 生产环境不能返回堆栈、SQL、连接串、API Key 或厂商原始错误。
8. LLM 流式调用不能持有数据库长事务。
9. 所有用户资源查询必须显式带用户所有权条件。
10. 前后端必须共用同一套错误码和响应结构定义。
11. 基础交互控件统一使用 Naive UI，不能同时引入 Tailwind CSS 和 UnoCSS。
12. Tailwind CSS 只能作为布局和简单样式辅助，不能成为唯一或主要样式方案。
13. 聊天消息、输入区、设置面板等复杂或复用样式必须使用语义化类名和 Scoped SCSS，禁止模板堆叠大量原子类、任意值和 `!important`。
14. Tailwind Preflight、全局样式和主题覆盖不得破坏 Naive UI 组件默认样式。
