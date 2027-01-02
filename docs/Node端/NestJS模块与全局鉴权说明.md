# NestJS 模块与全局鉴权说明

> 本文结合 `backend-nest/` 当前代码，说明 NestJS Module、依赖注入、全局 `JwtAuthGuard` 和 `@CurrentUser()` 之间的关系。重点是让第一次使用 NestJS 的人看懂：文件为什么这样放、Provider 为什么能被注入、全局 Guard 为什么注册在 `AuthModule` 而不是 `AppModule`。

## 1. Module 是什么

NestJS 的 Module 是一个用 `@Module()` 装饰的类，它既是**功能组装单元**，也是**依赖注入的作用域边界**。

Module 主要负责四件事：

```text
controllers  注册 HTTP 路由入口
providers    注册可被依赖注入的对象
imports      声明当前模块需要使用哪些其他模块的 Provider
exports      声明当前模块允许其他模块使用哪些 Provider
```

一个最基础的 Module 长这样：

```ts
@Module({
  imports: [],
  controllers: [DemoNoteController],
  providers: [DemoNoteService],
  exports: [],
})
export class DemoNotesModule {}
```

需要明确：NestJS 的 Module 不是把目录下所有文件自动关联起来。文件必须被显式放进对应配置，才会进入 Nest 的模块图或依赖注入容器。

---

## 2. Module 的四个字段

### 2.1 `controllers`：注册 HTTP 入口

`controllers` 告诉 NestJS：这个 Module 暴露哪些 Controller 路由。

```ts
@Module({
  controllers: [AuthController],
})
export class AuthModule {}
```

`AuthController` 中写了：

```ts
@Controller('auth')
export class AuthController {
  @Post('login')
  login() {}
}
```

Nest 启动后会注册对应路由，例如：

```text
POST /api/v1/auth/login
```

如果创建了 Controller 文件，但是没有把它放进任何已加载 Module 的 `controllers`，这些路由不会生效。

### 2.2 `providers`：注册可被依赖注入的对象

`providers` 告诉 NestJS：当前 Module 中有哪些对象交给 IoC 容器创建和管理。

```ts
@Module({
  controllers: [UserController],
  providers: [UserService],
})
export class UsersModule {}
```

`UserService` 上的 `@Injectable()` 只是标记“这个类可以被依赖注入”，并不会自动注册它。真正注册发生在：

```ts
providers: [UserService]
```

注册之后，同一个 Module 内的 Controller 才能通过构造函数拿到它：

```ts
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}
}
```

如果 `UserController` 使用了 `UserService`，但 Module 的 `providers` 中没有 `UserService`，Nest 启动或运行时会报依赖无法解析。

### 2.3 `imports`：使用其他 Module 导出的 Provider

假设 `AuthService` 需要使用 `UserService`：

```ts
@Injectable()
export class AuthService {
  constructor(private readonly userService: UserService) {}
}
```

`UserService` 属于 `UsersModule`，因此需要同时满足：

1. `UsersModule` 导出 `UserService`：

```ts
@Module({
  providers: [UserService],
  exports: [UserService],
})
export class UsersModule {}
```

2. `AuthModule` 导入 `UsersModule`：

```ts
@Module({
  imports: [UsersModule],
  providers: [AuthService, AuthTokenService, PasswordService],
})
export class AuthModule {}
```

这样 `AuthModule` 内的 Service、Guard 等对象才能注入 `UserService`。

注意区分两种看起来都叫“导入”的写法：

```ts
// TypeScript 文件导入：让当前文件能引用 UserService 类
import { UserService } from '../users/user.service';
```

```ts
// Nest Module 导入：让当前 Module 能注入 UsersModule 导出的 Provider
@Module({
  imports: [UsersModule],
})
export class AuthModule {}
```

只写 TypeScript `import` 并不会让 Nest 知道这个依赖来自哪个模块。

### 2.4 `exports`：控制 Provider 对其他 Module 是否可见

Module 内的 Provider 默认是私有的，只供当前 Module 使用。

只有放进 `exports`，其他导入了该 Module 的模块才能注入：

```ts
@Module({
  providers: [UserService],
  exports: [UserService],
})
export class UsersModule {}
```

当前模块间关系是：

```text
UsersModule
  └─ exports UserService

AuthModule
  └─ imports UsersModule
       ├─ AuthService 可以注入 UserService
       ├─ AuthTokenService 可以注入 UserService
       └─ JwtAuthGuard 可以注入 UserService
```

可以简单记成：

```text
providers  我内部创建什么
exports    我允许别人使用什么
imports    我需要使用别人什么
```

Controller 不需要放进 `exports`，因为 Controller 的职责是接收 HTTP 请求，不是给其他模块注入。

---

## 3. Model、Schema 与 Module 的关系

NestJS 的 `@Module()` 没有 `models` 配置。Drizzle Model 和 Zod Schema 都不是 Nest Provider，它们只是普通 TypeScript 模块。

例如 Service 直接导入 Drizzle 表：

```ts
import { users } from './user.model';
```

Controller 直接导入 Zod Schema：

```ts
import { loginSchema } from './auth.schema';
```

因此：

```text
Controller、Service、Guard、Pipe、Filter：由 Nest Module 管理
Model、Schema、普通工具函数：直接通过 TypeScript import 使用
```

数据库连接由全局 `DatabaseModule` 提供：

```ts
@Global()
@Module({
  imports: [DrizzleModule.forRootAsync(...)],
  exports: [DrizzleModule],
})
export class DatabaseModule {}
```

`@Global()` 让 `DatabaseModule` 导出的 Drizzle Provider 在整个应用中可见，所以 `UserService`、`AuthTokenService` 等 Service 可以直接注入 `@InjectDrizzle()`，不需要每个业务模块都重复导入 `DatabaseModule`。

---

## 4. 当前项目的模块图

```text
AppModule
├─ ConfigModule（全局配置）
├─ LoggerModule（全局日志）
├─ DatabaseModule（@Global，提供 Drizzle）
├─ DemoNotesModule
│  ├─ DemoNoteController
│  └─ DemoNoteService
├─ HealthModule
├─ UsersModule
│  ├─ UserController
│  ├─ UserService
│  └─ exports UserService
└─ AuthModule
   ├─ imports UsersModule
   ├─ imports JwtModule
   ├─ controllers: AuthController
   ├─ providers:
   │  ├─ PasswordService
   │  ├─ AuthTokenService
   │  ├─ AuthService
   │  └─ APP_GUARD -> JwtAuthGuard
   └─ exports AuthTokenService
```

依赖方向固定为：

```text
AuthModule ──imports──▶ UsersModule
AuthService ──uses────▶ UserService + PasswordService + AuthTokenService
JwtAuthGuard ──uses───▶ Reflector + AuthTokenService + UserService
```

`UsersModule` 不反向依赖 `AuthModule`，从而避免循环依赖。

---

## 5. 全局 `JwtAuthGuard` 为什么写在 `AuthModule`

### 5.1 全局效果来自 `APP_GUARD`

当前 `JwtAuthGuard` 注册方式是：

```ts
@Module({
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AuthModule {}
```

`APP_GUARD` 是 NestJS 的特殊注册令牌。只要一个已加载的 Module 注册了 `APP_GUARD`，Nest 就会把它对应的 Guard 应用到整个应用的所有 Controller。

因此全局 Guard 不要求必须写在 `AppModule`，也可以写在任意会被加载的功能模块中。

当前 `AppModule` 只需要导入 `AuthModule`：

```ts
@Module({
  imports: [AuthModule],
})
export class AppModule {}
```

`AuthModule` 被加载后，`APP_GUARD` 就会生效。

### 5.2 为什么放在 `AuthModule` 而不是 `AppModule`

`JwtAuthGuard` 的构造函数依赖：

```ts
constructor(
  private readonly reflector: Reflector,
  private readonly authTokenService: AuthTokenService,
  private readonly userService: UserService,
) {}
```

这些依赖在 `AuthModule` 的上下文中已经具备：

- `AuthTokenService` 是 `AuthModule` 自己的 Provider；
- `UserService` 由 `UsersModule` 导出，而 `AuthModule` 已导入 `UsersModule`；
- `Reflector` 是 Nest 框架提供的全局对象。

如果把 `APP_GUARD` 放到 `AppModule`，就需要在 `AppModule` 中重新保证这些依赖可见，容易让根模块承担认证模块的内部细节。

当前选择是：

```text
AppModule 负责导入认证模块
AuthModule 负责注册全局 JWT Guard 及其全部依赖
```

这是职责集中，不是因为全局 Guard 只能写在 `AuthModule`。

### 5.3 其他模块需要做什么

其他业务模块不需要导入 `AuthModule` 来获得登录校验。只要接口所在 Controller 被应用加载，就会自动经过全局 `JwtAuthGuard`。

例如 `ConversationModule`：

```ts
@Module({
  controllers: [ConversationController],
  providers: [ConversationService],
})
export class ConversationModule {}
```

它不需要为了鉴权写 `imports: [AuthModule]`。`JwtAuthGuard` 也不用从 `AuthModule` 导出，因为全局 Guard 由 Nest 在模块内部实例化，不是给其他模块注入的 Provider。

---

## 6. 一次受保护请求如何取得当前用户

以 `GET /api/v1/auth/me` 为例：

```text
GET /auth/me
  ↓
全局 JwtAuthGuard.canActivate()
  ├─ 检查接口是否标记 @Public()
  ├─ 校验 Authorization: Bearer <token>
  ├─ verifyAccessToken() 得到 userId + jti
  ├─ resolveAuthenticatedUser() 联表校验 user_tokens 和 users
  ├─ assertActive() 校验账号状态
  └─ request.user = toPublicUser(user)
  ↓
Controller 参数解析
  └─ @CurrentUser() 读取 request.user
  ↓
AuthController.me()
```

`JwtAuthGuard` 和 `@CurrentUser()` 使用同一个 Express Request 对象：

```text
Guard 阶段：request.user = currentUser
参数装饰器阶段：return request.user
```

这是对同一个请求对象的读写，不是两次数据库查询，也不是从 JWT 中直接读取用户资料。

如果接口标记了 `@Public()`，Guard 会直接放行，不会写入 `request.user`。因此公开接口不要直接使用 `@CurrentUser()`。

---

## 7. 新业务模块的标准写法

### 7.1 需要登录并获取当前用户

```ts
@Controller('conversations')
@ApiBearerAuth('access-token')
export class ConversationController {
  constructor(private readonly conversationService: ConversationService) {}

  @Get()
  list(@CurrentUser() currentUser: UserOut) {
    return this.conversationService.list(currentUser.id);
  }
}
```

Module：

```ts
@Module({
  controllers: [ConversationController],
  providers: [ConversationService],
})
export class ConversationModule {}
```

Controller 只需要直接导入 `CurrentUser` 装饰器和 `UserOut` 类型；不需要在 Module 中注册它们，也不需要导入 `AuthModule`。

Service 接收明确的用户 ID：

```ts
@Injectable()
export class ConversationService {
  list(userId: string) {
    // 按 userId 查询当前用户的会话
  }
}
```

### 7.2 需要公开访问

```ts
@Public()
@Post('login')
login() {}
```

`@Public()` 只是设置元数据，全局 Guard 读取到后会跳过认证。

### 7.3 需要调用 `UserService`

如果会话模块需要查询用户资料，才导入 `UsersModule`：

```ts
@Module({
  imports: [UsersModule],
  controllers: [ConversationController],
  providers: [ConversationService],
})
export class ConversationModule {}
```

### 7.4 需要调用 `AuthTokenService`

只有需要签发、校验或撤销会话时，才导入 `AuthModule`：

```ts
@Module({
  imports: [AuthModule],
  providers: [AdminUserService],
})
export class AdminModule {}
```

因为 `AuthModule` 的 `exports` 中包含 `AuthTokenService`。仅仅是保护接口不需要这样做。

---

## 8. 常见问题排查

| 现象 | 常见原因 | 排查方式 |
| --- | --- | --- |
| 接口 404 | Controller 没有放进 Module 的 `controllers`，或 Module 没有加载 | 检查 `controllers` 和 `AppModule.imports` |
| 启动时报无法解析 Service | Service 没有放进 `providers` | 检查当前 Module 的 `providers` |
| 其他模块注入不到 Service | 提供方没有 `exports`，或使用方没有 `imports` | 两边同时检查 |
| 新接口没有经过鉴权 | Controller 没有加载，或接口被标记了 `@Public()` | 检查 Module 和接口元数据 |
| `@CurrentUser()` 抛出未登录 | 接口是公开接口，Guard 没有执行写入 `request.user` | 不要对公开接口使用强制 `@CurrentUser()` |
| 数据库能注入但 Model 没注册 | Model 不是 Nest Provider，不需要注册 | Service 直接 import Drizzle Model |
| 把 Guard 移到 `AppModule` 后启动失败 | `AppModule` 的注入上下文没有 Guard 依赖 | 保留在 `AuthModule`，或补全依赖并明确重新设计 |

---

## 9. 一句话总结

```text
Module 是 NestJS 的依赖注入边界和功能组装单元：
controllers 注册路由
providers 注册可注入对象
imports 使用其他模块导出的对象
exports 允许其他模块使用自己的对象

Model 和 Schema 是普通 TypeScript 文件，不需要放进 Module。

APP_GUARD 是全局 Guard 注册令牌，放在已加载的任意 Module 都全局生效。
当前放在 AuthModule 是为了让认证 Guard 和认证依赖集中管理。
AppModule 只需导入 AuthModule。

CurrentUser 和 Public 是普通装饰器，直接 import 使用。
JwtAuthGuard 把用户写入 request.user，CurrentUser 再从同一个 Request 读取。
```
