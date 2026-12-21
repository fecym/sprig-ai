# 接口字段命名与 Pydantic 使用规范

本文记录 Sprig AI 从前端字段命名不一致开始，到最终确定“后端内部 snake_case、接口 JSON camelCase、前端直接 camelCase”这套方案的过程，并解释 Pydantic、FastAPI `response_model` 和 SQLAlchemy `db.refresh()` 的正确用法。

## 1. 最终结论

项目统一遵守下面的规则：

| 范围 | 命名方式 | 示例 |
|---|---|---|
| Python 变量、函数、模块 | `snake_case` | `user_id`、`display_name`、`base_url` |
| PostgreSQL 表名、列名 | `snake_case` | `user_tokens`、`created_at` |
| SQLAlchemy ORM 属性 | `snake_case` | `user.display_name` |
| Pydantic Python 字段 | `snake_case` | `display_name` |
| HTTP JSON 请求/响应字段 | `camelCase` | `displayName`、`baseUrl` |
| 前端变量、状态、Store 字段 | `camelCase` | `displayName`、`accessToken` |
| 前端领域模型属性 | `camelCase` | `llmConfigId`、`createdAt` |
| 类、接口、类型、Vue 组件 | `PascalCase` | `UserOut`、`LLMConfig`、`ChatPage.vue` |
| 常量 | `UPPER_SNAKE_CASE` | `DATABASE_KEY`、`LLM_PROTOCOL_OPTIONS` |
| CSS 类名 | `kebab-case` 或 BEM | `chat-message__content` |

一句话：

```text
Python 代码内部用 snake_case
数据库表和列用 snake_case
HTTP JSON 用 camelCase
前端代码直接使用 camelCase
```

## 2. 为什么最终不在前端做字段转换

最初的实现存在三种混乱情况：

- 一部分前端类型已经改成 `displayName`、`accessToken`。
- 另一部分类型和页面仍直接使用 `display_name`、`llm_config_id`。
- 后端 `UserOut` 又通过局部 `alias` 输出了一部分驼峰字段。

后来考虑过在前端增加 `mappers.ts`，把后端 `snake_case` 响应统一转成前端 `camelCase`。但这会带来三个问题：

1. 每个接口都要维护一份 raw DTO 和一份前端模型。
2. 新增字段时容易漏写映射。
3. Mock、真实接口和页面之间容易出现两套字段格式。

最终确定：**接口协议本身就是 camelCase，后端在 API 边界统一输出，前端不做字段转换。**

因此项目最终删除了：

```text
frontend/src/api/mappers.ts
frontend/src/types/api.ts
```

前端 API 模块直接发送和接收 camelCase 对象。

## 3. 后端统一使用 CamelModel

### 3.1 公共基类

所有对外 API Schema 继承 `backend/app/schemas/common.py` 中的 `CamelModel`：

```python
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )
```

三个配置的作用：

| 配置 | 作用 |
|---|---|
| `alias_generator=to_camel` | Python 字段 `display_name` 自动生成 JSON alias `displayName` |
| `populate_by_name=True` | 允许 Python 内部继续用 `display_name` 构造模型，同时接受接口传入的 `displayName` |
| `from_attributes=True` | 允许通过 `model_validate(orm_object)` 读取 SQLAlchemy ORM 对象属性 |

### 3.2 所有 Schema 继承它

请求 Schema：

```python
class UserCreateRequest(CamelModel):
    username: str
    phone: str
    display_name: str
    password: str
```

响应 Schema：

```python
class UserOut(CamelModel):
    id: UUID
    username: str
    phone: str
    display_name: str
    avatar_url: str | None = None
    status: str
    created_at: datetime
```

登录响应：

```python
class UserLoginOut(CamelModel):
    access_token: str
    user: UserOut
```

嵌套模型也必须继承 `CamelModel`，否则内层字段不会使用驼峰 alias。例如：

```python
class ApiResponse[T](CamelModel):
    code: int
    message: str
    data: T | None = None
```

`ApiResponse[UserOut]` 中，`data` 对应的 `UserOut` 会继续按驼峰输出。

### 3.3 不要在单个字段上零散写 alias

推荐的写法：

```python
class UserOut(CamelModel):
    display_name: str
    avatar_url: str | None = None
    created_at: datetime
```

不推荐的写法：

```python
class UserOut(BaseModel):
    display_name: str = Field(..., alias="displayName")
    avatar_url: str | None = Field(None, alias="avatarUrl")
    created_at: datetime = Field(..., alias="createdAt")
```

局部 alias 容易漏字段，也不利于统一维护。项目统一在 `CamelModel` 中配置一次。

### 3.4 Python 内部仍然使用 snake_case

定义：

```python
display_name: str
```

Python 内部仍然访问：

```python
user.display_name
```

接口 JSON 自动输出：

```json
{
  "displayName": "林晓"
}
```

数据库表和列也不会因此改名，仍然使用 `display_name`。

## 4. Pydantic 模型到底是什么

项目中存在三种容易混淆的模型。

### 4.1 SQLAlchemy Model

文件：`backend/app/models/user.py`

```python
class User(Base):
    __tablename__ = "users"

    display_name: Mapped[str | None] = mapped_column(String(50))
```

职责：

- 映射 PostgreSQL 的 `users` 表。
- 用于 Session 查询、插入、更新。
- 不负责 HTTP 响应格式。

### 4.2 Pydantic Request Schema

文件：`backend/app/schemas/user.py`

```python
class UserCreateRequest(CamelModel):
    display_name: str
    password: str
```

职责：

- 接收前端 JSON。
- 校验字段类型、长度和必填项。
- 自动完成 `displayName -> display_name` 的 alias 映射。

### 4.3 Pydantic Response Schema

```python
class UserOut(CamelModel):
    display_name: str
    created_at: datetime
```

职责：

- 定义接口响应结构。
- 校验响应数据。
- 生成 OpenAPI 文档。
- 自动按 alias 输出 camelCase。
- 过滤响应模型中未声明的内部字段。

因此，`UserOut` 是 Pydantic 模型，也是 API Schema；它不是 SQLAlchemy ORM 模型。

## 5. FastAPI 请求和响应的完整链路

### 5.1 请求进入

```python
@router.post("/register", response_model=ApiResponse[UserOut])
async def register(payload: UserCreateRequest, service: UserServiceDep):
    ...
```

前端发送：

```json
{
  "username": "demo",
  "phone": "13800138000",
  "displayName": "林晓",
  "password": "sprig1234"
}
```

FastAPI 在进入 Router 函数之前自动完成：

1. 解析 JSON。
2. 根据 `UserCreateRequest` 校验字段。
3. 根据 alias 把 `displayName` 映射到 `display_name`。
4. 创建 `UserCreateRequest` 实例并传给 `payload`。

因此 Router 内不需要再次写：

```python
payload = UserCreateRequest.model_validate(payload)  # 多余
```

请求校验由 FastAPI 自动完成，不需要手动调用 `model_validate`。

### 5.2 Service 处理业务和数据库

Service 负责：

- 查询数据库。
- 校验业务规则。
- 执行 `commit()`。
- 在需要时执行 `refresh()`。

Service 返回 SQLAlchemy ORM 对象或业务结果，不直接决定最终 HTTP JSON 长什么样。

### 5.3 ORM 转 Pydantic

如果 Service 返回的是 SQLAlchemy `User`：

```python
user = await service.get_user(user_id)
```

Router 在包装响应前执行：

```python
user_out = UserOut.model_validate(user)
```

`model_validate` 在这里的作用是：

```text
SQLAlchemy User -> Pydantic UserOut
```

同时完成字段类型校验。因为 `CamelModel` 配置了 `from_attributes=True`，Pydantic 可以直接读取：

```python
user.id
user.username
user.display_name
user.created_at
```

### 5.4 Router 返回响应

```python
return success_response(data=user_out)
```

路由声明：

```python
@router.get("/me", response_model=ApiResponse[UserOut])
async def get_me(
    current_user: CurrentUserDep,
) -> ApiResponse[UserOut]:
    user_out = UserOut.model_validate(current_user)
    return success_response(data=user_out)
```

最终 JSON：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "id": "0194f2c0-0000-7000-8000-000000000001",
    "username": "demo",
    "phone": "13800138000",
    "displayName": "林晓",
    "avatarUrl": null,
    "status": "active",
    "createdAt": "2026-12-21T20:00:00Z"
  }
}
```

## 6. model_validate、model_dump、response_model 的区别

### 6.1 model_validate

作用：

```text
任意数据 -> Pydantic 模型
```

示例：

```python
user_out = UserOut.model_validate(user)
```

也可以从字典构造：

```python
user_out = UserOut.model_validate(
    {
        "id": "...",
        "username": "demo",
        "phone": "13800138000",
        "display_name": "林晓",
        "avatar_url": None,
        "status": "active",
        "created_at": "2026-12-21T20:00:00Z",
    }
)
```

它不只是“检查”，还会返回一个校验后的 Pydantic 模型对象。

项目中主要用途：

```text
ORM Model -> Response Schema
```

### 6.2 model_dump

作用：

```text
Pydantic 模型 -> Python dict
```

示例：

```python
user_out = UserOut.model_validate(user)
data = user_out.model_dump()
```

默认结果是 Python 字段名：

```python
{
    "display_name": "林晓",
    "created_at": datetime(...),
}
```

按接口 alias 输出：

```python
data = user_out.model_dump(by_alias=True)
```

结果：

```python
{
    "displayName": "林晓",
    "createdAt": datetime(...),
}
```

转换成 JSON 可序列化类型：

```python
data = user_out.model_dump(
    mode="json",
    by_alias=True,
)
```

常用参数：

| 参数 | 作用 |
|---|---|
| `by_alias=True` | 输出 `displayName` 而不是 `display_name` |
| `exclude_unset=True` | 只输出调用方显式传入的字段 |
| `exclude_none=True` | 排除值为 `None` 的字段 |
| `mode="json"` | 转成 JSON 可序列化值 |

注意：`model_dump()` 只能用于 Pydantic 模型，不能直接用于 SQLAlchemy ORM 对象。

错误：

```python
user.model_dump()  # User 是 ORM 对象，没有这个方法
```

正确：

```python
UserOut.model_validate(user).model_dump()
```

### 6.3 response_model

`response_model` 是 FastAPI 路由配置，不是 Pydantic 方法：

```python
@router.get("/me", response_model=ApiResponse[UserOut])
```

职责：

1. 根据模型校验接口返回值。
2. 按模型过滤未声明字段。
3. 按 alias 输出 camelCase。
4. 生成 OpenAPI 文档。
5. 让接口响应契约集中在类型上。

FastAPI 默认使用 `response_model_by_alias=True`，因此 `CamelModel` 会在响应阶段自动输出驼峰字段。

### 6.4 返回给前端时需要使用 model_dump 吗

通常不需要。

推荐：

```python
user_out = UserOut.model_validate(user)
return success_response(data=user_out)
```

交给 FastAPI 根据 `response_model` 做最终序列化。

不推荐在 Router 中手动：

```python
return success_response(
    data=UserOut.model_validate(user).model_dump()
)
```

原因是：

- `model_dump()` 默认输出 `snake_case`。
- `datetime`、`UUID` 等仍然是 Python 类型。
- `response_model` 还会再处理一次。

只有以下非 FastAPI 场景才需要手动 `model_dump`：

- 写入队列消息。
- 写日志或审计数据。
- 脚本中生成 JSON。
- 自定义 WebSocket 消息。
- 手动构造缓存数据。

### 6.5 更新接口中的 model_dump

用户资料更新时有一个典型用途：

```python
data = payload.model_dump(exclude_unset=True)
```

请求：

```json
{
  "displayName": "新的名称"
}
```

`payload` 是 `UserUpdateRequest`，Python 字段是 `display_name`。`model_dump(exclude_unset=True)` 得到：

```python
{
    "display_name": "新的名称"
}
```

这样可以直接更新 ORM：

```python
for key, value in data.items():
    setattr(user, key, value)
```

这里**不要**使用 `by_alias=True`，因为 ORM 属性名是 `display_name`，不是 `displayName`。

## 7. db.refresh() 的正确使用

`db` 是 `AsyncSession`。`refresh()` 是异步方法，必须 `await`：

```python
await self.db.refresh(user)
```

### 7.1 传入什么

只传当前 Session 中的 ORM 实例：

```python
await self.db.refresh(user)
```

也可以只刷新指定字段：

```python
await self.db.refresh(
    user,
    attribute_names=["created_at", "updated_at"],
)
```

不能传：

```python
await self.db.refresh(user.id)       # 错误
await self.db.refresh(UserOut(...))  # 错误
await self.db.refresh("user_id")     # 错误
```

### 7.2 什么时候需要 refresh

#### 新增数据后，需要数据库生成的字段

```python
self.db.add(user)
await self.db.commit()
await self.db.refresh(user)
```

`refresh` 会重新执行 SELECT，获取：

- 数据库默认值，例如 `created_at`
- 数据库触发器生成的值
- 数据库计算列
- 其他数据库侧最新状态

登录 token 也一样：

```python
self.db.add(new_token)
await self.db.commit()
await self.db.refresh(new_token)
```

#### 更新数据后，需要最新数据库值

```python
user.display_name = "新名称"
await self.db.commit()
await self.db.refresh(user)
```

#### 只需要某个字段时

```python
await self.db.refresh(user, attribute_names=["updated_at"])
```

### 7.3 什么时候不需要 refresh

普通查询后：

```python
user = await self.db.get(User, user_id)
```

对象已经从数据库加载，不需要再次 refresh。

当前 Session 配置了：

```python
expire_on_commit=False
```

所以 commit 之后已加载字段不会自动过期。如果不需要数据库额外生成的字段，可以不 refresh。

### 7.4 refresh 不能替代 flush/commit

新增对象后必须先 flush 或 commit，才能 refresh：

```python
self.db.add(user)
await self.db.flush()
await self.db.refresh(user)
await self.db.commit()
```

或者当前项目使用的写法：

```python
self.db.add(user)
await self.db.commit()
await self.db.refresh(user)
```

两种都可以。后一种实现更直观；前一种把 refresh 放在同一事务内完成。

## 8. 错误响应和手工字典

所有普通响应仍然使用：

```json
{
  "code": 0,
  "message": "success",
  "data": {}
}
```

异常响应使用：

```json
{
  "code": 10001,
  "message": "请求的资源不存在",
  "data": null
}
```

本地调试异常信息也属于接口 JSON，手动构造的字典字段要自己写驼峰：

```json
{
  "code": 19000,
  "message": "服务器内部错误",
  "data": {
    "exceptionType": "RuntimeError",
    "exceptionMessage": "database connection failed",
    "traceback": "完整堆栈"
  }
}
```

因为普通 `dict` 不会自动经过 Pydantic alias 转换。

## 9. 前端规范

### 9.1 前端直接使用 camelCase

`frontend/src/types/models.ts`：

```ts
export interface User {
  id: string
  username: string | null
  phone: string | null
  displayName: string
  avatarUrl: string | null
  status: UserStatus
  createdAt: string
}
```

API 模块直接发送：

```ts
usersApi.updateMe({
  displayName: '新的名称',
})
```

直接接收：

```ts
const user = await usersApi.updateMe({
  displayName: '新的名称',
})

console.log(user.displayName)
```

不再有 `snakeToCamel`、`mappers.ts` 或 raw DTO 转换层。

### 9.2 页面、Composable 和 Store

全部使用 camelCase：

```ts
const activeLLMConfig = computed(
  () => llmConfigs.value.find((config) => config.id === activeConversation.value?.llmConfigId) ?? null,
)
```

不写：

```ts
config.base_url
conversation.llm_config_id
message.client_message_id
```

### 9.3 Mock 服务

Mock 服务模拟真实 FastAPI，所以也必须输出驼峰 JSON：

```ts
const session: AuthSession = {
  accessToken: `mock-access.${user.id}.${token.jti}`,
  user: toPublicUser(user),
}
```

Mock 数据结构和页面使用同一套字段名，不再维护两套格式。

### 9.4 ESLint 命名约束

`frontend/eslint.config.mjs` 已启用 `@typescript-eslint/naming-convention`：

- 前端变量、参数、属性必须是 `camelCase`。
- 类型、接口和组件必须是 `PascalCase`。
- 常量允许 `UPPER_SNAKE_CASE`。
- 外部协议值（例如 `warm_companion`）不属于变量名。
- Vite 环境变量 `VITE_*` 在 `env.d.ts` 中单独豁免。

## 10. 新增一个接口的完整检查清单

### 后端

1. SQLAlchemy Model 使用 `snake_case`。
2. 请求和响应 Pydantic Schema 继承 `CamelModel`。
3. 不在单个字段上重复写 alias。
4. Router 参数使用 Request Schema，FastAPI 自动校验请求。
5. 路由建议显式声明 `response_model=ApiResponse[...]`。
6. ORM 转响应模型使用 `ResponseSchema.model_validate(orm)`。
7. 更新请求需要读取显式提交字段时使用 `payload.model_dump(exclude_unset=True)`。
8. 只有需要数据库生成字段时才 `await db.refresh(orm)`。
9. 手工构造的普通 dict 必须自己使用 camelCase key。
10. 测试同时断言接口返回 camelCase 字段。

### 前端

1. 在 `frontend/src/types/models.ts` 中使用 camelCase 定义业务类型。
2. API 模块直接发送 camelCase payload，不写转换函数。
3. 页面、组件、表单、Composable、Store 全部使用 camelCase 属性。
4. Mock 返回 camelCase。
5. 运行 `pnpm typecheck`、`pnpm lint`、`pnpm build`。

## 11. 常见问题

### 为什么 `model_dump()` 默认是下划线？

因为 Python 字段定义是 `display_name`。`by_alias=True` 才会使用 alias `displayName`。

### 为什么 FastAPI 返回时不需要手动 `model_dump()`？

FastAPI 会根据响应类型和 `response_model` 完成序列化，默认会使用 alias。

### `response_model` 和 `model_validate` 重复吗？

角色不同：

```text
model_validate：把 ORM 对象变成响应 Schema
response_model：定义最终 HTTP 响应契约并完成输出校验
```

显式写 `model_validate` 让 Service/Router 的类型更明确，`response_model` 保证接口边界和 OpenAPI 正确。

### `db.refresh()` 会重新查整个对象吗？

默认会重新加载对象字段；如果只关心某个字段，可以传：

```python
await db.refresh(user, attribute_names=["updated_at"])
```

### ORM 转 dict 能用 `model_dump()` 吗？

不能直接调用。需要先转 Pydantic：

```python
data = UserOut.model_validate(user).model_dump(
    mode="json",
    by_alias=True,
)
```

如果是 FastAPI 接口，通常不需要这一步。

## 12. 最终流程总结

```text
前端 camelCase JSON
        │
        ▼
FastAPI 自动把请求 JSON 校验成 Pydantic Request Schema
        │
        ▼
Router -> Service -> SQLAlchemy ORM / PostgreSQL
        │
        ▼
Service 返回 ORM 对象
        │
        │ ResponseSchema.model_validate(orm)
        ▼
Pydantic Response Schema
        │
        │ response_model 校验、过滤、按 alias 序列化
        ▼
HTTP JSON（camelCase）
        │
        ▼
前端直接使用 camelCase 领域模型
```

记住四条规则即可：

```text
请求校验：FastAPI 自动 model_validate
ORM 转 Schema：手动 ResponseSchema.model_validate(orm)
更新字段提取：payload.model_dump(exclude_unset=True)
最终响应：交给 FastAPI response_model 序列化
```
