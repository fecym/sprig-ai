# 前端 API 接入契约

本文记录当前前端页面实际依赖的后端接口、请求体、响应体和 SSE 事件格式。后端实现完成前，开发环境默认使用前端 Mock 数据；关闭 Mock 后即可直接接入以下真实接口。

## 1. 通用约定

- 基础路径：`/api/v1`
- 鉴权方式：`Authorization: Bearer <access_token>`
- Refresh Token：由后端通过 `HttpOnly + Secure + SameSite` Cookie 管理
- 普通接口响应结构：

```json
{
  "status_code": 200,
  "message": "success",
  "data": {},
  "error": null,
  "request_id": "req_xxx"
}
```

- 错误响应中 `data` 为 `null`，`error.code` 为稳定错误码。
- 列表结果统一位于 `data: { items: [...], next_cursor: string | null }`。
- 所有对象字段以 [前端类型定义](../frontend/src/types/models.ts) 为准。

## 2. 认证与用户

### POST `/auth/register`

请求：

```json
{
  "username": "demo",
  "phone": "13800138000",
  "password": "sprig1234",
  "display_name": "林晓"
}
```

用户名和手机号至少填写一个。返回 `User`。

### POST `/auth/login`

请求：

```json
{
  "identifier": "demo",
  "password": "sprig1234"
}
```

返回 `AuthSession`：

```json
{
  "access_token": "jwt...",
  "token_type": "Bearer",
  "expires_in": 1800,
  "user": {}
}
```

同时设置 Refresh Cookie。

### POST `/auth/refresh`

读取 Refresh Cookie，返回新的 `AuthSession`。

### POST `/auth/logout`

吊销当前登录会话，`data` 为 `null`。

### POST `/auth/logout-all`

吊销当前用户全部会话，`data` 为 `null`。

### GET `/auth/me`

返回当前 `User`。

### PATCH `/users/me`

请求：

```json
{
  "display_name": "新的展示名称"
}
```

返回更新后的 `User`。

## 3. 性格模板

### GET `/persona-templates`

返回：

```json
{
  "items": [
    {
      "key": "warm_companion",
      "name": "温暖陪伴型",
      "description": "先理解感受，再给出回应，语气自然柔和。",
      "highlights": ["先共情再建议", "语气自然柔和"],
      "version": 1,
      "is_default": true
    }
  ],
  "next_cursor": null
}
```

## 4. LLM 配置

### GET `/llm-configs`

返回 `Paginated<LLMConfig>`。

### POST `/llm-configs`

请求 `LLMConfigInput`：

```json
{
  "name": "DeepSeek 主力",
  "protocol": "openai_chat_completions",
  "base_url": "https://api.deepseek.com/v1",
  "model": "deepseek-chat",
  "api_key": "sk-xxx",
  "default_params": {
    "temperature": 0.7,
    "max_tokens": 2048,
    "timeout_seconds": 60
  },
  "max_context_tokens": 64000,
  "is_default": true,
  "enabled": true
}
```

协议枚举：

- `openai_chat_completions`
- `openai_responses`
- `anthropic_messages`
- `gemini_generate_content`

返回创建后的 `LLMConfig`。响应中不得返回完整 API Key，只返回 `has_api_key` 和 `api_key_last4`。

### PATCH `/llm-configs/{id}`

请求体与创建一致。`api_key` 语义：

- 不传或空字符串：保持原密钥。
- 非空字符串：替换密钥。
- `null`：清除已保存密钥。

### DELETE `/llm-configs/{id}`

成功时 `data` 为 `null`。被会话引用时返回 `409 RESOURCE_CONFLICT`。

### POST `/llm-configs/{id}/test`

返回 `LLMConfigTestResult`：

```json
{
  "success": true,
  "message": "连接成功，模型响应正常",
  "latency_ms": 520
}
```

失败时返回标准错误响应，例如 `502 LLM_UPSTREAM_ERROR`。

## 5. 会话

### GET `/conversations`

返回 `Paginated<Conversation>`。列表项建议额外返回：

- `llm_config_name`
- `last_message_preview`

### POST `/conversations`

请求：

```json
{
  "llm_config_id": "llm_xxx"
}
```

不传时使用当前用户的默认启用配置。返回创建后的 `Conversation`。

### PATCH `/conversations/{id}`

请求：

```json
{
  "title": "新的标题",
  "llm_config_id": "llm_xxx"
}
```

字段均可选。修改模型只影响下一轮生成。返回更新后的 `Conversation`。

### DELETE `/conversations/{id}`

删除会话及其消息和 AI 设置，成功时 `data` 为 `null`。

## 6. AI 人格设置

### GET `/conversations/{id}/ai-settings`

返回当前会话的 `AISettings`。

### PATCH `/conversations/{id}/ai-settings`

请求：

```json
{
  "ai_name": "小语",
  "user_alias": "林晓",
  "persona_key": "warm_companion",
  "extra_instructions": "回答尽量简洁"
}
```

### POST `/conversations/{id}/ai-settings/reset`

恢复默认值并返回 `AISettings`。

## 7. 消息与 SSE

### GET `/conversations/{id}/messages?limit=50&cursor=...`

返回 `Paginated<Message>`，`items` 按 `seq` 升序排列。

### POST `/conversations/{id}/messages`

请求头：`Accept: text/event-stream`

请求：

```json
{
  "client_message_id": "client_xxx",
  "content": "用户消息"
}
```

成功时返回 `text/event-stream`，事件顺序：

1. `message.started`

```json
{
  "user_message": {},
  "assistant_message": {}
}
```

2. `message.delta`

```json
{
  "message_id": "msg_xxx",
  "delta": "文本增量"
}
```

3. `message.usage`

```json
{
  "message_id": "msg_xxx",
  "prompt_tokens": 120,
  "completion_tokens": 80,
  "total_tokens": 200
}
```

4. `message.completed`

```json
{
  "message": {}
}
```

失败时发送 `message.failed`，其 `data` 使用与普通接口一致的标准错误结构。

### POST `/conversations/{id}/messages/{message_id}/retry`

同样返回 SSE，仅允许重试 `failed`、`canceled`、`interrupted` 状态的助手消息。

### POST `/conversations/{id}/messages/{message_id}/cancel`

停止生成，将消息标记为 `canceled`，返回更新后的 `Message`。

## 8. 前端 Mock 模式

开发环境文件 `frontend/.env.development` 默认：

```text
VITE_USE_MOCKS=true
```

关闭 Mock 接入真实后端：

```text
VITE_USE_MOCKS=false
VITE_API_BASE_URL=/api/v1
```

Mock 实现位于 `frontend/src/mocks`，只在开发环境按需动态加载，不进入生产首屏包。
