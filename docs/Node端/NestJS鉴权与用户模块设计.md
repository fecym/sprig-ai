# NestJS 鉴权与用户模块设计

> 当前 NestJS 已按本文实现 `UsersModule + AuthModule`，并继续遵守既有约束：支持用户名或手机号登录、JWT Access Token、单账号单会话、`user_tokens` 表、无 Refresh Token、统一响应 `{ code, message, data }`、接口 JSON 使用 camelCase。

## 1. 设计目标

本模块需要解决五件事：

1. 用户注册、资料查询和资料更新；
2. 使用用户名或手机号 + 密码登录；
3. 签发 JWT，并通过 `user_tokens` 实现单账号单会话；
4. 为所有受保护接口提供统一鉴权；
5. 退出登录、账号禁用或修改密码后，旧 JWT 能立即失效。

本项目不设计：

- Refresh Token；
- 多设备同时在线；
- 第三方 OAuth 登录；
- 短验证码登录；
- 用户角色权限系统（后续需要时再加 `roles` / `permissions`）。

## 2. 模块边界：User 与 Auth 各管什么

推荐拆成两个 NestJS 模块，**AuthModule 单向依赖 UsersModule**。

### 2.1 UsersModule

负责“用户是谁”和“用户资料”：

- `users` 表 Model；
- 用户注册写入；
- 按 ID 查询用户；
- 按用户名/手机号查询登录用户；
- 校验账号状态；
- 更新当前用户资料；
- 输出安全的 `UserOut`，永远不返回 `passwordHash`。

### 2.2 AuthModule

负责“用户如何证明身份”和“当前登录会话”：

- `user_tokens` 表 Model；
- 密码哈希与密码校验；
- JWT 签发、验签、过期校验；
- 单会话记录 upsert、校验、删除；
- 注册、登录、退出、当前用户的 HTTP 接口；
- 全局 `JwtAuthGuard`；
- `@Public()`、`@CurrentUser()` 装饰器。

### 2.3 为什么 Auth 依赖 User，而 User 不依赖 Auth

```text
AuthModule ──imports──▶ UsersModule
AuthService ──uses────▶ UserService
AuthGuard   ──uses────▶ AuthTokenService + UserService

UsersModule 不 import AuthModule
```

这样可以避免循环依赖：

- 登录需要查用户，所以 Auth 依赖 User 很自然；
- 用户资料更新不需要登录模块参与；
- 当前用户身份通过全局 Guard 放入 Request，业务模块不需要导入 AuthService；
- 修改密码属于认证行为，放在 AuthService；
- 管理员禁用用户需要同时更新用户状态和删除 token，可由更高层的账户管理 Service 组合调用 UserService 与 AuthTokenService。

## 3. 推荐目录结构

```text
src/
├─ users/
│  ├─ user.model.ts              users 表
│  ├─ user.schema.ts             注册、登录、资料更新入参 Schema
│  ├─ user.presenter.ts          数据库实体 → 安全 UserOut
│  ├─ user.service.ts            用户创建、查询、资料更新
│  ├─ user.controller.ts         PATCH /user
│  └─ users.module.ts            导出 UserService
└─ auth/
   ├─ auth-token.model.ts        user_tokens 表
   ├─ auth.schema.ts             登录、注册、鉴权相关 Schema 类型
   ├─ password.service.ts        Argon2id 哈希与校验
   ├─ auth-token.service.ts      JWT 签发、验签、单会话表操作
   ├─ auth.service.ts            注册、登录、退出、获取当前用户
   ├─ auth.guard.ts              全局 JWT 鉴权 Guard
   ├─ current-user.decorator.ts  获取 Request 中的当前用户
   ├─ public.decorator.ts        标记无需登录的接口
   ├─ auth.controller.ts         /auth/* 接口
   └─ auth.module.ts             组装并注册 APP_GUARD
```

`src/database/schema/index.ts` 聚合：

```text
users
userTokens
```

`src/database/schema/index.ts` 用于 Drizzle 运行时类型；Drizzle Kit 的迁移输入由 `drizzle.config.ts` 的显式 `schema` 数组控制。当前 `users` / `user_tokens` 仍由 Alembic 管理，因此暂不加入 Drizzle 迁移列表。

## 4. 模块依赖关系

```text
AppModule
├─ DatabaseModule
├─ UsersModule
│  ├─ UserController
│  └─ UserService（exports）
└─ AuthModule
   ├─ imports UsersModule
   ├─ imports JwtModule
   ├─ AuthController
   ├─ AuthService
   ├─ AuthTokenService
   ├─ PasswordService
   ├─ JwtAuthGuard（APP_GUARD）
   └─ @Public / @CurrentUser
```

后续业务模块例如 ConversationModule、LlmConfigModule：

- 不导入 AuthModule；
- Controller 使用 `@CurrentUser()` 得到当前用户；
- Service 只接收 `userId`；
- 需要查用户资料时再导入 UsersModule 并注入 UserService。

Module 的 `imports`、`providers`、`exports`、`controllers` 分别做什么，`APP_GUARD` 为什么可以放在 `AuthModule` 并全局生效，以及 `@CurrentUser()` 如何读取 `request.user`，详见 [NestJS 模块与全局鉴权说明](NestJS模块与全局鉴权说明.md)。

## 5. 数据库设计

### 5.1 `users`

| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | UUID | 主键；现有表无数据库默认值，由 UserService 生成 |
| `username` | varchar(50) | 可空；trim + lowercase 后唯一 |
| `phone` | varchar(20) | 可空；去掉空格和横线后唯一，兼容 11 位手机号或 + 国际号码 |
| `passwordHash` / `password_hash` | varchar | 非空；只保存 Argon2id 哈希 |
| `displayName` / `display_name` | varchar(50) | 可空；输出时按用户名、手机号、“用户”兜底 |
| `avatarUrl` / `avatar_url` | varchar | 可空 |
| `status` | varchar(20) | `active` / `disabled`，服务创建时固定写入 `active` |
| `createdAt` / `created_at` | timestamptz | 通过 `timestamps()` 自动生成 |
| `updatedAt` / `updated_at` | timestamptz | 通过 `timestamps()` 自动生成 |

约束与规则：

- 唯一约束名称保持 `users_username_key`、`users_phone_key`，与现有 Alembic 表一致；
- PostgreSQL 唯一约束允许多个 `NULL`，所以用户可以只填用户名或只填手机号；
- `username` 3～50 位，以字母开头，只能包含字母、数字和下划线；
- 手机号只做字符清理和格式校验，不强制把已存在的 11 位手机号改成 `+86`；
- `password_hash` 永远不能出现在 API 响应、日志和异常详情中。

当前 Drizzle Model 与真实数据库保持一致：

```ts
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    username: varchar('username', { length: 50 }),
    phone: varchar('phone', { length: 20 }),
    passwordHash: varchar('password_hash').notNull(),
    displayName: varchar('display_name', { length: 50 }),
    avatarUrl: varchar('avatar_url'),
    status: varchar('status', { length: 20 })
      .$type<'active' | 'disabled'>()
      .notNull(),
    ...timestamps(),
  },
  (table) => [
    unique('users_username_key').on(table.username),
    unique('users_phone_key').on(table.phone),
  ],
);
```

### 5.2 `user_tokens`

现有 Alembic 物理表结构为：

| 字段 | 类型 | 当前约束与说明 |
| --- | --- | --- |
| `id` | UUID | 主键；应用侧生成 |
| `userId` / `user_id` | UUID | 非空外键 `users.id`；唯一约束 `uq_user_tokens_user_id` |
| `jti` | varchar | 当前 JWT 唯一标识；唯一约束 `uq_user_tokens_jti` |
| `expiresAt` / `expires_at` | timestamptz | 当前 token 过期时间 |
| `createdAt` / `created_at` | timestamptz | 首次登录时间 |
| `updatedAt` / `updated_at` | timestamptz | 最近一次登录更新时间 |

数据库层通过 Alembic 迁移 `78d44053898a` 增加以下唯一索引：

```text
uq_user_tokens_user_id  UNIQUE(user_id)
uq_user_tokens_jti      UNIQUE(jti)
```

这样 `user_id` 唯一直接保证单账号单会话，`jti` 唯一避免当前 token 标识重复。Nest 登录逻辑仍采用：

```text
事务开始
  → SELECT users.id ... FOR UPDATE 锁定用户行
  → 查询该用户的 user_tokens
  → 恰好一条：更新 jti / expires_at
  → 0 条：插入一条
  → 多条脏数据：全部删除后重新插入一条
事务提交
```

用户行锁和数据库唯一约束共同保护并发登录；即使两个登录请求同时到达，也只会有一条会话记录成功保留。

迁移时不要保存：

- JWT 原文；
- Refresh Token；
- 多设备会话历史；
- token 哈希。

当前 `user_tokens` 只记录“这个用户当前唯一有效的 jti 和过期时间”。

### 5.3 与现有 Alembic 表的兼容问题

FastAPI 的 `users`、`user_tokens` 由 Alembic 管理。`user_tokens` 已通过迁移增加：

```text
id 主键 + user_id 唯一约束 + jti 唯一约束
```

在 Nest 正式接管这两张表前，必须先选择唯一迁移所有者：

1. **推荐开发阶段**：Nest 使用独立数据库或独立 schema 做完整实现，等功能完成后再迁移数据并切换；
2. **如果共享同一个数据库**：先冻结 Alembic 对这两张表的修改，由一方调整约束后再让 Drizzle 接管；
3. 不要在 Alembic 已经管理的表上直接让 Drizzle `db:generate` 生成 `CREATE TABLE users` 并执行，否则会表已存在冲突；
4. 同一张表只能有一个迁移工具负责，不能让 Alembic 和 Drizzle 同时修改。

## 6. 标识符规范化

### 6.1 用户名

建议规则：

- 去掉首尾空格；
- 转小写后存储；
- 长度 3～50；
- 建议格式 `^[a-z][a-z0-9_]{2,49}$`；
- 不允许纯 11 位手机号形式，避免和手机号登录产生歧义。

例如：

```text
输入：Demo_User
存储：demo_user
```

### 6.2 手机号

当前实现以兼容现有用户数据为先：

- 去掉首尾空格；
- 去掉中间的空格和横线；
- 允许 11 位手机号或带 `+` 的国际号码；
- 长度最多 20 个字符；
- 不做强制 `+86` 转换，避免现有 FastAPI 用户数据出现格式不一致。

示例：

```text
输入：138-0013-8000
存储：13800138000
```

本阶段没有短信验证码，手机号只做格式规范化和唯一性校验，不代表已验证手机号归属。

### 6.3 登录标识

登录接口字段仍按前端契约固定为 `username`，但它的含义是“统一登录标识”：

```json
{
  "username": "demo",
  "password": "sprig1234"
}
```

或者：

```json
{
  "username": "13800138000",
  "password": "sprig1234"
}
```

登录查询使用一条 OR 条件：

```text
username = 去空格并转小写的输入
OR
phone = 去空格后的输入
```

用户名注册时统一转小写，手机号注册时统一清理格式，登录输入由 Schema 做同样的 trim/小写处理后直接等值匹配，因此可以同时使用 `users_username_key` 和 `users_phone_key` 索引。

为了避免 OR 同时命中不同用户，注册时必须保证用户名与手机号两个集合互不交叉：

- Nest 用户名必须以字母开头，纯手机号格式无法通过注册校验；
- Nest 注册查重会把填写的 username 和 phone 两个值分别拿去检查 users.username、users.phone 两列；
- Python 的 `get_user_by_identifiers` 同样对 username / phone 两列做交叉查重；
- 因此某个用户的手机号不能注册成另一个用户的用户名，登录 OR 查询不会产生歧义。

## 7. 密码设计

推荐使用 Argon2id，不保存明文密码，也不保存可逆加密。

依赖：

```bash
pnpm add argon2 @nestjs/jwt
```

不需要引入 Passport。

密码校验规则：

- 注册密码长度 8～100；
- 密码不自动 trim，空格也是密码的一部分；
- 登录时只校验，不重新校验“密码强度”；
- Argon2id 使用随机 salt；
- 数据库只保存 Argon2 输出的编码哈希字符串；
- 输出 User 时绝对不能包含 `passwordHash`。

`PasswordService` 职责：

```text
hash(password)   → Argon2id 哈希
verify(password, hash) → boolean
```

Argon2id 初始参数可使用 OWASP 推荐的低内存基线：

```text
type: argon2id
memoryCost: 19456 KiB
timeCost: 2
parallelism: 1
```

这些参数后续可以通过配置调整，但不要在每次请求中动态修改参数，否则旧哈希验证可能不一致。

## 8. JWT 设计

### 8.1 为什么使用 `@nestjs/jwt` 而没有使用 Passport Strategy

本项目只需要一种 Bearer Token：

- 没有 OAuth；
- 没有第三方登录；
- 没有多种 Passport Strategy；
- JWT 签发和验签逻辑不复杂。

NestJS 中使用 `Strategy` 通常指：

```text
@nestjs/passport
+ passport-jwt
+ class JwtStrategy extends PassportStrategy(Strategy)
```

Passport Strategy 的主要价值是统一管理多种认证方式，例如：

- 本地账号密码 Strategy；
- JWT Strategy；
- Refresh Token Strategy；
- API Key Strategy；
- 微信、GitHub、Google 等 OAuth Strategy。

当前项目只有一种认证方式：`Authorization: Bearer <accessToken>`。并且每次请求还必须额外完成两个项目专属校验：

1. 根据 JWT `sub` 查询 `user_tokens`，比较 `jti`；
2. 同时取得 `users` 当前资料，确认状态为 `active`。

即使改写成 Passport `JwtStrategy`，它的 `validate(payload)` 仍然需要调用 `AuthTokenService` 和 `UserService`：

```ts
@Injectable()
class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly tokenService: AuthTokenService,
    private readonly userService: UserService,
  ) {
    super({ /* 提取 Bearer Token 和密钥配置 */ });
  }

  async validate(payload: AccessTokenPayload) {
    const user = await this.tokenService.resolveAuthenticatedUser(
      payload.sub,
      payload.jti,
    );
    this.userService.assertActive(user);
    return user;
  }
}
```

可以看到，Passport Strategy 只帮忙抽取和校验 JWT，无法省掉本项目最核心的 `user_tokens.jti`、用户状态和业务错误码转换逻辑。

当前实现把职责拆成：

```text
JwtAuthGuard
  ├─ 调用 AuthTokenService.verifyAccessToken()  校验 JWT
  ├─ 调用 AuthTokenService.resolveAuthenticatedUser() 一次 JOIN 校验 jti 并取用户
  └─ 调用 UserService.assertActive() 校验用户状态
```

这样做的原因：

- 项目当前只有一种认证方式，不需要运行时选择 Strategy；
- 少安装 `@nestjs/passport`、`passport`、`passport-jwt`，少一层框架抽象；
- JWT、`user_tokens` 和用户状态逻辑集中在 `AuthTokenService` / `UserService`，Guard 只做编排；
- 校验失败可以直接抛 `AppError`，继续使用项目统一错误码和统一响应；
- 对新手更直观，能一眼看懂一次请求到底做了哪些校验。

这不是否定 Strategy 模式。后续如果增加以下需求，再引入 `@nestjs/authentication` 或 Passport Strategy 更合适：

- 用户名密码、JWT、API Key、服务间 Token 同时存在；
- 接入微信、GitHub 等第三方 OAuth；
- 不同接口需要切换不同认证来源；
- 不同调用方需要不同的令牌验证和身份映射规则。

届时可以保留现有 `AuthTokenService` 和 `UserService`，只把 `JwtAuthGuard` 的执行部分替换为 Strategy，业务层不会受影响。

### 8.2 Token 内容

只签发 Access Token，不签发 Refresh Token。

JWT Claims：

| Claim | 说明 |
| --- | --- |
| `sub` | 用户 ID（UUID） |
| `jti` | 当前登录会话唯一标识（UUID） |
| `iat` | 签发时间 |
| `exp` | 过期时间，默认 1 天 |

这些 claim 与 Python FastAPI 端 `backend/app/core/security.py` 保持一致。为了让 Python 和 Nest 签发的 token 可以互相校验，不额外加入 `iss`、`aud`、`token_type`、`nbf` 等字段。

不要把以下信息放进 JWT：

- 手机号；
- 密码；
- 密码哈希；
- 用户资料；
- API Key；
- 权限列表或任何敏感信息。

### 8.3 环境变量

`src/config/env.ts` 已增加并通过 Zod 校验：

```dotenv
JWT_SECRET_KEY=至少32个字符的随机密钥
JWT_EXPIRES_IN=1d
```

要求：

- `JWT_SECRET_KEY` 至少 32 个字符，生产环境必须使用密钥管理服务；
- `JWT_EXPIRES_IN` 支持秒数、`30m`、`12h`、`1d`，最大 365 天；
- 开发、测试、生产使用不同密钥；
- 不把密钥写入代码仓库，不在日志中打印 secret。

当前使用 HS256，与现有 FastAPI 保持一致；两端读取同一 `JWT_SECRET_KEY` 后可以直接验签对方签发的 token。后续如果多个内部服务需要本地验签，可统一升级为 RS256/EdDSA + JWKS，只需替换 `AuthTokenService` 的签发/验签实现。

## 9. 单账号单会话流程

### 9.1 登录

```text
POST /auth/login
  → 根据 username/phone 查询用户
  → 校验密码
  → 校验用户状态 active
  → 生成 jti、iat、exp
  → 签发 JWT
  → 事务：锁定 users 行并更新/创建唯一 user_tokens 记录
  → 返回 { accessToken, user }
```

数据库已经通过 `uq_user_tokens_user_id` 保证同一用户只有一条会话；当前实现为了兼容已有数据和并发登录，仍在事务中锁定 `users` 行后更新/插入 session，唯一约束作为最终兜底：

```text
旧记录：jti = A
新登录：jti = B，更新同一条记录
旧 JWT：jti = A
下一次请求：A != B → AUTH_SESSION_REVOKED / 401
```

后续也可以把当前实现进一步简化为一条 `INSERT ... ON CONFLICT (user_id) DO UPDATE`，外部行为不变。

### 9.2 受保护接口校验

全局 `JwtAuthGuard` 校验顺序：

1. 读取 `Authorization: Bearer <token>`；
2. JWT 验签；
3. 校验 `sub`、`jti`、`iat`、`exp` 和签名/过期时间；
4. 从 `sub` 获取 `userId`，从 `jti` 获取 token 标识；
5. 用一次 `user_tokens INNER JOIN users` 查询取得会话和用户安全字段；
6. 确认恰好一条会话，对比数据库 `jti` 与 JWT `jti`；
7. 校验数据库 `expires_at` 尚未过期；
8. 确认用户状态为 `active`；
9. 把安全用户对象放入 `request.user`。

该 JOIN 查询不读取 `password_hash`，只选择请求上下文需要的用户安全字段，因此相比之前的两次查询减少一次数据库往返。

错误映射：

| 场景 | 业务码 | HTTP |
| --- | --- | --- |
| 未提供 Token / 签名无效 / claim 格式错误 | `AUTH_TOKEN_INVALID (11001)` | 401 |
| JWT 或数据库会话已过期 | `AUTH_TOKEN_EXPIRED (11002)` | 401 |
| 新设备登录、退出登录、jti 不匹配 | `AUTH_SESSION_REVOKED (11003)` | 401 |
| 用户被禁用 | `ACCOUNT_DISABLED (11004)` | 403 |
| 用户名/手机号或密码错误 | `AUTH_INVALID_CREDENTIALS (11000)` | 401 |

### 9.3 退出登录

```text
POST /auth/logout
  → Guard 已经确认当前用户和 jti 有效
  → 删除该用户的 user_tokens 记录
  → 返回 { code: 0, message: 'success', data: null }
```

删除后旧 JWT 再请求会因为没有 `user_tokens` 记录而返回 `AUTH_SESSION_REVOKED`。

### 9.4 修改密码、账号禁用

后续增加以下操作时，都必须在成功提交后删除 `user_tokens` 记录：

- 修改密码；
- 账号禁用；
- 管理员强制下线；
- 用户注销账号。

这样旧 JWT 会立即失效。

当前阶段 `PATCH /user` 不允许用户修改：

- `status`；
- `username`；
- `phone`；
- `password_hash`。

其中 `status` 必须由管理员或系统控制；用户名、手机号变更涉及唯一约束和验证流程，后续单独设计。

## 10. Nest 组件职责

### 10.1 `PasswordService`

```text
hash(password): Promise<string>
verify(password, hash): Promise<boolean>
```

只负责密码哈希，不查数据库。

### 10.2 `UserService`

负责用户资料和数据库操作：

```text
createUser(input): Promise<UserEntity>
findById(id): Promise<UserEntity | null>
findForLogin(identifier): Promise<UserEntity | null>
assertActive(user): void
updateProfile(userId, input): Promise<UserOut>
toPublicUser(user): UserOut
```

注意：

- `findForLogin` 返回给 AuthService 的内部结果可以包含 `passwordHash`；
- Controller 返回前必须经过 `UserPresenter.toPublicUser`；
- 不允许把 Drizzle 查询的整行直接返回前端，否则会泄露 `passwordHash`。

### 10.3 `AuthTokenService`

负责 JWT 和 `user_tokens`：

```text
issueAccessToken(userId): Promise<string>
verifyAccessToken(token): Promise<{ userId, jti }>
resolveAuthenticatedUser(userId, jti): Promise<UserProfile>
revoke(userId): Promise<void>
```

JWT 加解密和数据库会话校验都集中在这里，避免散落在 Guard、Controller 和业务 Service 中。

### 10.4 `AuthService`

负责认证业务流程：

```text
register(input): Promise<UserOut>
login(input): Promise<{ accessToken, user }>
logout(userId): Promise<void>
```

`GET /auth/me` 直接返回 `@CurrentUser()`，不需要重复查询数据库。

调用关系：

```text
AuthService
  ├─ UserService
  ├─ AuthTokenService
  └─ PasswordService
```

### 10.5 `JwtAuthGuard`

当前注册为全局 Guard：

```ts
{
  provide: APP_GUARD,
  useClass: JwtAuthGuard,
}
```

理由：默认所有接口都受保护，公开接口必须显式标记 `@Public()`，避免新接口忘记加 Guard。

`APP_GUARD` 是全局注册令牌，不要求必须写在 `AppModule`。当前把注册放在 `AuthModule`，是因为 `JwtAuthGuard` 依赖的 `AuthTokenService` 和 `UserService` 在 `AuthModule` 的注入上下文中已经可见；`AppModule` 只需要导入 `AuthModule`。全局 Guard 不需要导出，其他业务模块也不需要导入 `AuthModule` 才能获得鉴权。

需要公开的接口：

```text
POST /api/v1/auth/register
POST /api/v1/auth/login
GET  /api/v1/health/live
GET  /api/v1/health/ready
```

注意：Swagger `/docs` 是静态文档，不经过 Controller Guard。

### 10.6 装饰器

`@Public()`：跳过 JWT 校验。

```ts
@Public()
@Post('login')
login() {}
```

`@CurrentUser()`：读取 Guard 写入 Request 的当前用户。

```ts
import type { UserOut } from '../users/user.presenter';

@Get('me')
me(@CurrentUser() currentUser: UserOut) {}
```

`UserOut` 只包含安全字段：

```text
id
username
phone
displayName
avatarUrl
status
createdAt
```

不要把 `passwordHash` 放进 `request.user`。

## 11. 接口设计

### 11.1 `POST /api/v1/auth/register`

公开接口。

请求：

```json
{
  "username": "demo",
  "phone": "13800138000",
  "password": "sprig1234",
  "displayName": "林晓"
}
```

约束：

- `username`、`phone` 至少一个；
- `password` 8～100；
- `username`、`phone` 规范化后唯一；
- `displayName` 不传时按 `username`、`phone`、`用户` 顺序兜底。

返回 `UserOut`，不包含密码哈希。

### 11.2 `POST /api/v1/auth/login`

公开接口。

请求字段固定为 `username`：

```json
{
  "username": "demo",
  "password": "sprig1234"
}
```

`username` 的值可以是用户名，也可以是手机号。

返回：

```json
{
  "accessToken": "jwt...",
  "user": {}
}
```

不返回 Refresh Token，不设置 Refresh Cookie。

错误：

- 用户不存在、密码错误、用户已禁用统一返回 `AUTH_INVALID_CREDENTIALS`，避免枚举账号；
- 但如果用户已登录后被禁用，后续受保护接口返回 `ACCOUNT_DISABLED`。

### 11.3 `GET /api/v1/auth/me`

受保护接口，返回当前登录用户 `UserOut`。

### 11.4 `POST /api/v1/auth/logout`

受保护接口，删除当前用户的唯一 `user_tokens` 记录，返回 `data: null`。

### 11.5 `PATCH /api/v1/user`

受保护接口，只更新当前用户资料：

```json
{
  "displayName": "新名称",
  "avatarUrl": "https://example.com/avatar.png"
}
```

允许字段：

- `displayName`
- `avatarUrl`

不允许普通用户修改：

- `status`
- `passwordHash`
- `username`
- `phone`
- `id`

后续如果要做修改密码，单独设计：

```text
POST /api/v1/auth/change-password
```

校验旧密码，更新密码哈希，并删除 `user_tokens`，要求用户重新登录。

## 12. Swagger / OpenAPI

AuthController：

- `@ApiTags('auth')`
- 注册、登录：公开，不加 `@ApiBearerAuth`
- `me`、`logout`：加 `@ApiBearerAuth('access-token')`

UserController：

- `@ApiTags('user')`
- `PATCH /user`：加 `@ApiBearerAuth('access-token')`

项目基础架构已经在 `DocumentBuilder` 中注册了名为 `access-token` 的 Bearer JWT 方案，后续接口只需要引用这个名称。

## 13. 错误码复用

沿用现有错误码，不新增用户/认证专属码：

```text
VALIDATION_ERROR              10000  参数或业务校验失败
RESOURCE_ALREADY_EXISTS       10002  用户名或手机号重复
RESOURCE_NOT_FOUND            10001  用户不存在
AUTH_INVALID_CREDENTIALS      11000  登录凭证错误
AUTH_TOKEN_INVALID            11001  Token 缺失或无效
AUTH_TOKEN_EXPIRED            11002  Token 已过期
AUTH_SESSION_REVOKED          11003  会话已被替换或注销
ACCOUNT_DISABLED              11004  账号被禁用
```

业务层只抛 `AppError`，不写 `status_code`；HTTP 状态由 `common/errors/http-status.ts` 统一映射。

## 14. 与业务模块的协作

### 14.1 获取当前用户

Conversation、LLMConfig、Persona 等受保护 Controller：

```ts
@Controller('llm-configs')
@ApiBearerAuth('access-token')
export class LlmConfigController {
  constructor(private readonly llmConfigService: LlmConfigService) {}

  @Get()
  list(@CurrentUser() currentUser: UserOut) {
    return this.llmConfigService.list(currentUser.id);
  }
}
```

业务 Service 不需要知道 JWT，只接收 `userId`。

### 14.2 服务间查询用户

如果会话模块需要确认用户资料：

```text
ConversationService
  → 注入 UserService
  → userService.findById(userId)
```

需要导入 `UsersModule`，不要导入 `AuthModule` 或直接查 `user_tokens`。

### 14.3 管理员禁用用户

后续需要管理员功能时，可以增加：

```text
AdminUserService
  ├─ UserService.disableUser(userId)
  └─ AuthTokenService.revoke(userId)
```

`AdminUserService` 所在模块同时导入 `UsersModule` 和 `AuthModule`，AuthModule 需要导出 `AuthTokenService`。

这样仍然是单向关系：

```text
AuthModule → UsersModule
AdminModule → AuthModule + UsersModule
```

不会出现循环依赖。

## 15. 测试清单

测试按“关键链路少量覆盖”的原则保留，不为每个方法堆 mock 单测。

### 15.1 保留的单元测试

- 启动配置校验：必填配置、JWT 和文件日志安全项；
- `PasswordService`：Argon2id 哈希与密码校验；
- `AuthService`：注册密码哈希、登录签发、错误密码失败；
- `AuthTokenService`：JWT 过期时间解析、验签成功/过期/非法映射。

JWT、单会话、用户状态和完整路由链路由一套 E2E 与真实 PostgreSQL 冒烟覆盖。

### 15.2 E2E 测试

```text
1. 注册用户
2. 使用用户名登录 → 成功
3. GET /auth/me → 成功
4. 使用手机号再次登录 → 旧 accessToken 调 /auth/me 返回 401
5. 新 accessToken 调 /auth/me → 成功
6. POST /auth/logout
7. 新 accessToken 调 /auth/me → 401
8. 错误密码登录 → 11000 / 401
9. 重复注册 → 10002 / 409
10. 非法 Token → 11001 / 401
```

同时检查：

- 响应不包含 `passwordHash`；
- 日志不包含密码、Token；
- 新登录后旧 token 立即失效；
- 应用重启后 `user_tokens` 仍然能校验。

## 16. 推荐实现顺序

### 第一步：依赖和环境变量

```bash
cd backend-nest
pnpm add @nestjs/jwt argon2
```

在 `src/config/env.ts` 增加：

```text
JWT_SECRET_KEY
JWT_EXPIRES_IN
```

### 第二步：表和约束

1. 先确定 Nest 是否接管现有 `users` / `user_tokens` 表；
2. 新建 `user.model.ts` 和 `auth-token.model.ts`；
3. 当前已通过 Alembic 增加 `user_id` / `jti` 唯一约束，Nest 暂不生成该表的 Drizzle 迁移；
4. 在 `database/schema/index.ts` 聚合；
5. 生成并审查迁移。

### 第三步：UsersModule

1. `UserService`；
2. `UserPresenter`；
3. `UserController`；
4. `UsersModule` 导出 `UserService`。

### 第四步：AuthModule

1. `PasswordService`；
2. `AuthTokenService`；
3. `AuthService`；
4. `JwtAuthGuard`、`@Public()`、`@CurrentUser()`；
5. `AuthController`；
6. `AuthModule` 导入 `UsersModule` 和 `JwtModule`；
7. 在 `AuthModule` 注册 `APP_GUARD`。

### 第五步：接口和测试

按照第 11 节的五个接口实现，并补齐第 15 节测试。

## 17. 关键决策总结

1. **分两个模块**：`UsersModule` 管用户，`AuthModule` 管登录和会话；
2. **依赖方向固定**：`AuthModule` 依赖 `UsersModule`，反向不依赖；
3. **不引入 Passport**：当前只有 JWT Bearer，自定义 Guard 更简单清晰；
4. **密码使用 Argon2id**；
5. **JWT 不存敏感信息**；
6. **单账号单会话**：当前通过用户行锁保证一条 session，接管表结构后再升级 `user_id` 唯一约束；
7. **鉴权默认全局开启**，公开接口显式 `@Public()`；
8. **所有受保护接口通过 Guard 校验 JWT + user_tokens + 用户状态**；
9. **退出、改密、禁用都必须删除 user_tokens**；
10. **响应只返回安全 UserOut，绝不返回数据库整行**；
11. **Alembic 与 Drizzle 不能同时管理同一张用户表**。
