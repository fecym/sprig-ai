# Pino 日志说明

> 本文解释 `backend-nest/` 为什么使用 Pino、Pino 与 `pino-http` / `nestjs-pino` 的关系、当前日志配置如何工作，以及业务代码应该怎样写日志。

## 1. Pino 是什么

Pino 是 Node.js 生态中常用的结构化日志库。

“结构化日志”是指日志不是一整段随意拼接的文本，而是带固定字段的对象，例如：

```json
{
  "level": "info",
  "time": "2026-12-27T12:00:00.000Z",
  "service": "Sprig AI Node API",
  "environment": "production",
  "requestId": "9dd8b2d8-4ec4-4af3-8a36-8aecf777f94a",
  "context": "DemoNoteService",
  "noteId": "7f78b4f8-ee33-4aa9-9be9-403346182e5a",
  "msg": "创建示例记录成功"
}
```

这样日志平台可以按字段搜索：

```text
requestId = 9dd8...     查一次请求经过的所有日志
level = error           只看错误
service = Sprig AI...   查某个服务的日志
noteId = 7f78...        查某条记录的操作记录
```

Pino 的特点是：

- 默认输出单行 JSON；
- 写入性能开销较低；
- 支持日志级别；
- 支持请求上下文；
- 支持敏感字段脱敏；
- 支持子 Logger 和自定义字段；
- 可以和 NestJS、Express、Fastify 等框架集成。

## 2. 为什么不用 `console.log`

小示例里 `console.log` 很方便，但正式后端会遇到问题。

| 对比项 | `console.log` | Pino |
| --- | --- | --- |
| 日志级别 | 没有统一级别 | `trace` / `debug` / `info` / `warn` / `error` / `fatal` |
| 结构化字段 | 通常自己拼字符串 | 直接输出 JSON 字段 |
| 请求 ID | 需要手工拼 | 中间件自动生成并绑定上下文 |
| 生产采集 | 文本解析困难 | JSON 可直接被日志平台解析 |
| 敏感字段脱敏 | 容易漏 | 可配置 `redact` 路径 |
| 上下文 | 没有统一机制 | 请求级 Logger / 子 Logger |
| 性能 | 大量同步格式化容易拖慢 | 专为高吞吐日志设计 |
| 日志治理 | 难以统一 | 可集中配置、分级和过滤 |

本项目不使用 `console.log` 写业务日志。只有 `main.ts` 启动阶段还没完成 Logger 初始化时，才用控制台输出启动失败信息。

## 3. Pino 相关包的职责

当前项目在 `package.json` 中安装了这些包：

```text
pino
pino-http
nestjs-pino
pino-pretty
pino-roll
```

它们不是重复的，而是分工不同。

### 3.1 `pino`：日志内核

`pino` 是最核心的日志库，负责：

- 创建 Logger；
- 判断日志级别；
- 把对象序列化为 JSON；
- 处理时间、字段、脱敏；
- 输出到 stdout 或其他流。

可以单独使用：

```ts
import pino from 'pino';

const logger = pino({ level: 'info' });
logger.info({ userId: 'u-1' }, '用户登录成功');
```

但在 NestJS 中，我们不会在业务 Service 里直接 `pino()`，而是交给 `nestjs-pino` 统一集成。

### 3.2 `pino-http`：HTTP 请求日志

`pino-http` 在 Pino 外增加 HTTP 请求能力：

- 每个请求生成/读取请求 ID；
- 创建请求级 Logger；
- 自动记录请求方法、URL、响应状态码、耗时；
- 把请求级 Logger 放进上下文；
- 在响应结束时输出访问日志。

它输出的大致结构：

```json
{
  "req": {
    "id": "request-001",
    "method": "GET",
    "url": "/api/v1/demo/notes"
  },
  "res": {
    "statusCode": 200
  },
  "responseTime": 3,
  "msg": "request completed"
}
```

对应 SQL/接口排查时，能看到哪个请求、什么路径、耗时多少、状态码多少。

### 3.3 `nestjs-pino`：NestJS 适配层

`nestjs-pino` 把 Pino 接入 NestJS：

- 提供 `LoggerModule`；
- 提供 `Logger`，作为 NestJS LoggerService 的替代实现；
- 提供 `PinoLogger`，用于依赖注入；
- 自动注册 HTTP 日志中间件；
- 维护请求上下文；
- 可以和 Nest 的 `app.useLogger()`、异常过滤器、模块系统协作。

当前项目的关系：

```text
NestJS 业务代码
  → @nestjs/common Logger 或 PinoLogger
  → nestjs-pino LoggerModule
  → pino-http 请求中间件
  → pino 日志内核
  → stdout
```

### 3.4 `pino-pretty`：开发环境可读格式化

Pino 默认输出 JSON。JSON 适合生产采集，但人眼看起来累：

```json
{"level":30,"msg":"request completed","responseTime":3}
```

`pino-pretty` 把同一份 JSON 格式化成：

```text
[2026-12-27 12:00:00.000] INFO: request completed
    responseTime: 3
```

当前项目只在 `NODE_ENV=development` 的控制台输出中启用 `pino-pretty`。生产环境和磁盘文件保持标准 Pino JSON。

注意：`pino-pretty` 是展示层工具，不是生产日志基础设施的必需品，不要把它当成日志数据源。

## 4. 当前项目的日志架构

相关文件：

```text
backend-nest/src/config/logger.config.ts    Pino 参数
backend-nest/src/app.module.ts              LoggerModule 注册
backend-nest/src/main.ts                    app.useLogger()
backend-nest/src/common/filters/global-exception.filter.ts  异常日志
```

一次请求的日志链路大致为：

```text
HTTP 请求进入
  ↓
pino-http 中间件
  ├─ 从 X-Request-ID 读取请求 ID
  ├─ 没有则生成 UUID
  ├─ 写入响应头 X-Request-ID
  └─ 绑定请求级 Logger 上下文
  ↓
Nest Guard / Pipe / Controller / Service
  ├─ 业务 Logger 自动带 service、environment、requestId 等上下文
  └─ 业务日志写入 pino
  ↓
ResponseInterceptor 包装响应
  ↓
pino-http 记录请求完成：statusCode、responseTime
  ↓
输出到 stdout
  ├─ development：pino-pretty 可读文本
  └─ production：单行 JSON

可选 LOG_TO_FILE=true
  └─ pino-roll：同时写入 JSON 磁盘文件并按大小轮转
```

## 5. 当前 `logger.config.ts` 逐项说明

核心配置：

```ts
export function createLoggerParams(
  configService: ConfigService<AppConfig, true>,
): Params {
  const environment = configService.getOrThrow('NODE_ENV');
  const logLevel = configService.getOrThrow('LOG_LEVEL');
  const serviceName = configService.getOrThrow('APP_NAME');
  const serviceVersion = configService.getOrThrow('APP_VERSION');
  const isDevelopment = environment === 'development';
  const logToFile = configService.getOrThrow('LOG_TO_FILE');
  const logFilePath = configService.getOrThrow('LOG_FILE_PATH');
  const logFileMaxBytes = configService.getOrThrow('LOG_FILE_MAX_BYTES');
  const logFileBackupCount = configService.getOrThrow('LOG_FILE_BACKUP_COUNT');

  const consoleTarget = isDevelopment
    ? {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:standard' },
      }
    : { target: 'pino/file', options: { destination: 1 } };

  const logFileTarget = logToFile
    ? {
        target: 'pino-roll',
        options: {
          file: resolve(process.cwd(), logFilePath),
          size: logFileMaxBytes / (1024 * 1024),
          limit: { count: logFileBackupCount },
          mkdir: true,
        },
      }
    : null;

  return {
    pinoHttp: {
      level: logLevel,
      timestamp: stdTimeFunctions.isoTime,
      base: {
        service: serviceName,
        version: serviceVersion,
        environment,
      },
      genReqId: (request, response) => resolveRequestId(request, response),
      customProps: (request) => ({ requestId: request.id }),
      customLogLevel: (_request, response, error) => {
        if (error || response.statusCode >= 500) {
          return 'error';
        }
        if (response.statusCode >= 400) {
          return 'warn';
        }
        return 'info';
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-api-key"]',
          'req.headers["x-service-token"]',
          'res.headers["set-cookie"]',
        ],
        censor: '[REDACTED]',
      },
      transport: logFileTarget
        ? { targets: [consoleTarget, logFileTarget] }
        : isDevelopment
          ? consoleTarget
          : undefined,
    },
  };
}
```

逐项解释：

| 配置 | 作用 |
| --- | --- |
| `level` | 日志最低输出级别，来自 `LOG_LEVEL` |
| `timestamp` | 使用 ISO 时间，例如 `2026-12-27T12:00:00.000Z` |
| `base` | 每条日志都带 `service`、`version`、`environment` |
| `genReqId` | 读取或生成请求 ID，并设置响应头 |
| `customProps` | 把请求 ID 放在日志顶层，方便统一查询 |
| `customLogLevel` | 根据 HTTP 状态自动决定 `info` / `warn` / `error` |
| `redact` | 自动脱敏 Authorization、Cookie、API Key 等 |
| `transport` | 不写文件时，开发用 `pino-pretty`、生产直接 stdout；`LOG_TO_FILE=true` 时同时启用控制台和 `pino-roll` |

说明：Pino 启用 `transport` 时不允许顶层自定义 `formatters.level`，因此 JSON 中使用标准数字级别（例如 `info=30`），`pino-pretty` 会自动把它显示成 `INFO`。

## 6. 开发环境和生产环境

### 6.1 开发环境

条件：

```dotenv
NODE_ENV=development
LOG_LEVEL=debug
```

效果：

- 使用 `pino-pretty`；
- 带颜色；
- 时间更适合人阅读；
- 默认输出 `debug` 及以上日志；
- 方便本地看请求、SQL、业务过程。

### 6.2 测试环境

条件：

```dotenv
NODE_ENV=test
LOG_LEVEL=silent
```

测试中通常不关心日志输出，设置 `silent` 可以保持测试结果干净。

### 6.3 生产环境

条件：

```dotenv
NODE_ENV=production
LOG_LEVEL=info
```

效果：

- 不使用 `pino-pretty`；
- 每条日志一行 JSON；
- 交给 Docker / Kubernetes / 云平台日志采集；
- 不在生产环境输出 `debug`、`trace` 的大量日志。

生产样例：

```json
{"level":30,"time":"2026-12-27T12:00:00.000Z","service":"Sprig AI Node API","version":"0.1.0","environment":"production","requestId":"9dd8b2d8-4ec4-4af3-8a36-8aecf777f94a","req":{"id":"9dd8b2d8-4ec4-4af3-8a36-8aecf777f94a","method":"GET","url":"/api/v1/demo/notes"},"res":{"statusCode":200},"responseTime":3,"msg":"request completed"}
```

## 7. 日志级别

Pino 常用级别从低到高：

```text
trace → debug → info → warn → error → fatal
```

| 级别 | 本项目建议用途 |
| --- | --- |
| `trace` | 极详细调试，一般不长期开启 |
| `debug` | 开发环境详细流程、条件分支 |
| `info` | 服务启动、重要业务操作成功 |
| `warn` | 可预期业务拒绝、重试、降级、4xx |
| `error` | 5xx、数据库异常、下游服务失败、程序 bug |
| `fatal` | 进程无法继续运行的关键错误 |
| `silent` | 不输出日志，主要用于测试 |

配置示例：

```dotenv
# 只看错误
LOG_LEVEL=error

# 本地查看详细日志
LOG_LEVEL=debug
```

不要把 `error` 当成“只要出错就必须打印”，例如：

- 用户输入校验失败：通常是 `warn`，由校验管道转换成 4xx；
- 用户不存在：通常是业务 `warn`；
- 数据库连接断了：`error`；
- 未处理异常：`error` + 完整堆栈；
- 服务无法启动：`fatal` 或启动失败控制台信息。

## 8. Request ID 与链路追踪

### 8.1 Request ID 是什么

Request ID 是每次请求的唯一标识。

没有 Request ID 时，日志看起来像：

```text
用户不存在
请求完成 404
数据库查询慢
```

无法知道这三条是不是同一个请求产生的。

有 Request ID 后：

```text
requestId=abc-123 用户不存在
requestId=abc-123 请求完成 404
requestId=abc-123 请求耗时 20ms
```

可以按 `abc-123` 把整个请求链路串起来。

### 8.2 当前项目如何生成

`resolveRequestId`：

1. 读取请求头 `X-Request-ID`；
2. 检查格式是否为 1～128 位字母、数字、`.`、`_`、`:`、`-`；
3. 合法则沿用，便于上游网关或前端传入同一个 ID；
4. 不合法或没有则生成 UUID；
5. 写入响应头 `X-Request-ID`；
6. 绑定到当前请求 Logger；
7. 自动访问日志和业务日志带对应 `requestId`。

示例：

```bash
curl -H 'X-Request-ID: order-20261227-001' \
  http://127.0.0.1:3000/api/v1/health/live
```

响应头会包含：

```http
X-Request-ID: order-20261227-001
```

如果调用方不传，响应会自动生成类似：

```http
X-Request-ID: 9dd8b2d8-4ec4-4af3-8a36-8aecf777f94a
```

### 8.3 跨服务调用

如果后续 Node 服务调用另一个 Python 服务，建议继续传递：

```http
X-Request-ID: 上游请求 ID
```

下游服务在日志里记录同一个 ID，排查一次请求时就能把多个服务的日志串起来。

## 9. 业务代码怎么写日志

推荐使用 NestJS 的 `Logger`：

```ts
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class DemoNoteService {
  private readonly logger = new Logger(DemoNoteService.name);

  async createDemoNote(noteId: string, title: string) {
    // 第二个参数是日志消息，前面对象中的字段会进入结构化日志
    this.logger.log({ noteId, title }, '创建示例记录成功');

    this.logger.warn({ noteId }, '示例记录即将过期');

    try {
      // 业务逻辑
    } catch (error) {
      this.logger.error({ err: error, noteId }, '创建示例记录失败');
      throw error;
    }
  }
}
```

要点：

- `new Logger('上下文名称')` 可以在每个 Service 中创建一个实例；
- 使用对象携带 `noteId`、`userId`、`conversationId` 等排查字段；
- 错误对象放在 `err` 字段；
- 不要在日志中拼接用户完整输入、密码、Token、API Key；
- 不要在业务代码里直接 `import pino from 'pino'` 再创建 Logger，统一使用项目已接入的 Nest Logger/Pino 集成。

## 10. PinoLogger 和 Nest Logger 的区别

### `@nestjs/common` Logger

```ts
import { Logger } from '@nestjs/common';

private readonly logger = new Logger(DemoNoteService.name);
```

适合业务 Service / Controller，原因是：

- Nest 标准写法；
- 已经通过 `app.useLogger(app.get(Logger))` 接到 Pino；
- 不依赖具体日志实现，未来更换日志框架时业务代码不需要改。

### `PinoLogger`

```ts
import { PinoLogger } from 'nestjs-pino';

constructor(private readonly logger: PinoLogger) {
  this.logger.setContext(GlobalExceptionFilter.name);
}
```

适合基础设施模块，例如全局异常过滤器，需要直接使用 Pino 上下文和结构化能力时使用。

当前项目的 `GlobalExceptionFilter` 使用 `PinoLogger`，业务模块优先使用 Nest 标准 `Logger`。

## 11. 敏感字段脱敏

当前配置自动脱敏：

```text
req.headers.authorization
req.headers.cookie
req.headers["x-api-key"]
req.headers["x-service-token"]
res.headers["set-cookie"]
```

日志中会变成：

```json
{
  "authorization": "[REDACTED]",
  "cookie": "[REDACTED]"
}
```

但仍要注意：脱敏只针对配置中的路径，不是“万能保险”。

必须遵守：

- 不把密码、API Key、JWT、验证码、身份证号、完整手机号等主动放进日志；
- 请求体默认不打印；
- 不要把整个 LLM API Key 或 API Key 密文写入日志；
- 用户输入需要日志时只打印长度、类型或经过脱敏的摘要；
- 生产环境不要为了排查问题把完整请求头/请求体打开并长期保留。

## 12. 日志输出到哪里

当前支持两种模式。

### 12.1 默认：只输出 stdout

```dotenv
LOG_TO_FILE=false
```

- 开发环境控制台经过 `pino-pretty` 格式化；
- 生产环境控制台输出单行 JSON；
- 由 Docker / Kubernetes / 日志采集器负责收集、轮转和归档。

这是容器化部署的推荐默认值。

### 12.2 可选：同时写本地磁盘

```dotenv
LOG_TO_FILE=true
LOG_FILE_PATH=logs/app.log
LOG_FILE_MAX_BYTES=10485760
LOG_FILE_BACKUP_COUNT=5
```

- 控制台仍保留输出；
- 磁盘文件始终输出标准 JSON；
- 使用 `pino-roll` 按 `LOG_FILE_MAX_BYTES` 轮转；
- `LOG_FILE_BACKUP_COUNT` 控制保留的历史文件数量；
- 相对路径以启动进程的工作目录为基准；
- `pino-roll` 会给当前文件追加轮转编号，例如 `logs/app.1.log`；
- 默认关闭，避免容器只读文件系统或平台日志重复采集。

`pino-roll` 的 `size` 单位是 MB，代码会把 `LOG_FILE_MAX_BYTES` 转换后再传给 transport。

## 13. 常见问题

### Q1：为什么控制台看到的是彩色文本，不是 JSON？

因为开发环境启用了 `pino-pretty`。生产环境设置：

```dotenv
NODE_ENV=production
```

会恢复原始单行 JSON。

### Q2：为什么日志里没有 `debug`？

检查：

```dotenv
LOG_LEVEL=debug
```

测试环境当前默认是 `silent`，所以测试时不输出日志是正常的。

### Q3：为什么所有日志都带 `service` 和 `environment`？

因为配置了 Pino `base`，这两个字段会附加到应用日志。

### Q4：为什么日志里有 `requestId` 又有 `req.id`？

`req.id` 是 `pino-http` 根据 `genReqId` 生成的请求标识；`requestId` 是我们通过 `customProps` 放到顶层的统一查询字段。两者值相同，业务查询优先用顶层 `requestId`。

### Q5：日志能当审计记录吗？

不一定。日志主要用于运行排查，可能被采集平台截断、轮转或降采样。真正的合规审计、消息快照、LLM 调用快照应写入数据库并建立独立业务表。

### Q6：能否在日志中打印 SQL？

开发时可以临时打印，但不要默认把所有 SQL 参数打入生产日志，因为可能包含用户隐私、Token 或 API Key。需要时只打印 SQL 模板和耗时，敏感参数必须脱敏。

## 14. 当前项目日志检查清单

提交前检查：

- 业务日志使用 `Logger`，不是 `console.log`；
- 日志级别合理，4xx 不滥用 `error`；
- 错误日志带 `err` 对象，保留堆栈；
- 不输出密码、Token、API Key、Cookie、Authorization；
- 关键操作带可关联 ID，例如 `userId`、`noteId`、`requestId`；
- 不在循环中打印大量重复 debug 日志；
- 修改日志配置后同时检查开发环境和生产 JSON 输出。
