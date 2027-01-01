import { Body, Controller, type INestApplication, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Logger } from 'nestjs-pino';
import { z } from 'zod';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { AuthService } from './../src/auth/auth.service';
import { AuthTokenService } from './../src/auth/auth-token.service';
import { Public } from './../src/auth/public.decorator';
import { AppError } from './../src/common/errors/app-error';
import { ErrorCode } from './../src/common/errors/error-code';
import type { AppConfig } from './../src/config/env';
import { DemoNoteService } from './../src/demo-notes/demo-note.service';
import type { UserEntity } from './../src/users/user.model';
import type { UserOut } from './../src/users/user.presenter';
import { UserService } from './../src/users/user.service';

/** 校验测试请求 Schema；只在 E2E 测试控制器中使用，不属于业务接口。 */
const validationProbeSchema = z.object({
  count: z.coerce.number().int().min(1),
});

/** 仅用于验证全局 Pipe、Interceptor、Filter 能协同工作的测试控制器。 */
@Public()
@Controller('__architecture-test')
class ValidationProbeController {
  @Post('echo')
  echo(
    @Body({ schema: validationProbeSchema })
    body: z.infer<typeof validationProbeSchema>,
  ) {
    return body;
  }
}

describe('NestJS 基础架构 (e2e)', () => {
  let app: INestApplication<App>;
  let databaseExecuteMock: ReturnType<typeof jest.fn<() => Promise<unknown>>>;
  type AsyncTestMock = ReturnType<
    typeof jest.fn<(...args: any[]) => Promise<any>>
  >;
  type SyncTestMock = ReturnType<typeof jest.fn<(...args: any[]) => any>>;
  let demoNoteServiceMock: {
    create: AsyncTestMock;
    list: AsyncTestMock;
    getById: AsyncTestMock;
    update: AsyncTestMock;
    remove: AsyncTestMock;
  };
  let authServiceMock: {
    register: AsyncTestMock;
    login: AsyncTestMock;
    logout: AsyncTestMock;
  };
  let authTokenServiceMock: {
    verifyAccessToken: AsyncTestMock;
    resolveAuthenticatedUser: AsyncTestMock;
  };
  let userServiceMock: {
    assertActive: SyncTestMock;
    toPublicUser: SyncTestMock;
    updateProfile: AsyncTestMock;
  };

  const demoNote = {
    id: '7f78b4f8-ee33-4aa9-9be9-403346182e5a',
    title: '示例标题',
    content: '示例内容',
    isPublished: false,
    createdAt: new Date('2026-12-27T12:00:00.000Z'),
    updatedAt: new Date('2026-12-27T12:00:00.000Z'),
  };

  const userEntity: UserEntity = {
    id: '8e968377-c9a7-404d-bb15-0d0fb93291f5',
    username: 'demo_user',
    phone: '13800138000',
    passwordHash: 'must-not-leak',
    displayName: '林晓',
    avatarUrl: null,
    status: 'active',
    createdAt: new Date('2026-12-27T12:00:00.000Z'),
    updatedAt: new Date('2026-12-27T12:00:00.000Z'),
  };

  const userOut: UserOut = {
    id: userEntity.id,
    username: userEntity.username,
    phone: userEntity.phone,
    displayName: userEntity.displayName ?? '用户',
    avatarUrl: null,
    status: 'active',
    createdAt: userEntity.createdAt,
  };

  const userProfile = {
    id: userEntity.id,
    username: userEntity.username,
    phone: userEntity.phone,
    displayName: userEntity.displayName,
    avatarUrl: userEntity.avatarUrl,
    status: userEntity.status,
    createdAt: userEntity.createdAt,
    updatedAt: userEntity.updatedAt,
  };

  beforeAll(async () => {
    // 健康检查只验证是否执行了 SELECT 1，不要求测试机器真的启动 PostgreSQL。
    databaseExecuteMock = jest
      .fn<() => Promise<unknown>>()
      .mockResolvedValue([{ '?column?': 1 }]);
    demoNoteServiceMock = {
      create: jest
        .fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue(demoNote),
      list: jest
        .fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue({ total: 1, list: [demoNote] }),
      getById: jest
        .fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue(demoNote),
      update: jest
        .fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue(demoNote),
      remove: jest
        .fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue(undefined),
    };
    authServiceMock = {
      register: jest
        .fn<(...args: any[]) => Promise<any>>()
        .mockResolvedValue(userOut),
      login: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({
        accessToken: 'jwt-access-token',
        user: userOut,
      }),
      logout: jest
        .fn<(...args: any[]) => Promise<any>>()
        .mockResolvedValue(undefined),
    };
    authTokenServiceMock = {
      verifyAccessToken: jest
        .fn<(...args: any[]) => Promise<any>>()
        .mockResolvedValue({ userId: userEntity.id, jti: 'jti-e2e' }),
      resolveAuthenticatedUser: jest
        .fn<(...args: any[]) => Promise<any>>()
        .mockResolvedValue(userProfile),
    };
    userServiceMock = {
      assertActive: jest.fn<(...args: any[]) => any>(),
      toPublicUser: jest.fn<(...args: any[]) => any>().mockReturnValue(userOut),
      updateProfile: jest
        .fn<(...args: any[]) => Promise<any>>()
        .mockResolvedValue(userOut),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationProbeController],
    })
      .overrideProvider(getDrizzleToken())
      .useValue({ execute: databaseExecuteMock })
      .overrideProvider(DemoNoteService)
      .useValue(demoNoteServiceMock)
      .overrideProvider(AuthService)
      .useValue(authServiceMock)
      .overrideProvider(AuthTokenService)
      .useValue(authTokenServiceMock)
      .overrideProvider(UserService)
      .useValue(userServiceMock)
      .compile();

    app = moduleFixture.createNestApplication();
    const configService =
      app.get<ConfigService<AppConfig, true>>(ConfigService);

    app.useLogger(app.get(Logger));
    app.setGlobalPrefix(configService.getOrThrow('API_PREFIX'));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health/live 返回统一成功结构和请求 ID', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 0,
          message: 'success',
          data: {
            status: 'ok',
            service: 'Sprig AI Node API',
            version: '0.1.0',
            environment: 'test',
          },
        });
      });

    expect(response.headers['x-request-id']).toMatch(
      /^[A-Za-z0-9._:-]{1,128}$/,
    );
  });

  it('上游传入 X-Request-ID 时原样透传', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('X-Request-ID', 'e2e-request-id-001')
      .expect(200)
      .expect('X-Request-ID', 'e2e-request-id-001');
  });

  it('GET /api/v1/health/ready 执行数据库探针并返回 Terminus 结果', async () => {
    databaseExecuteMock.mockClear();

    await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200)
      .expect(({ body }) => {
        expect(body.code).toBe(0);
        expect(body.message).toBe('success');
        expect(body.data.status).toBe('ok');
        expect(body.data.details.database.status).toBe('up');
      });

    expect(databaseExecuteMock).toHaveBeenCalledTimes(1);
  });

  it('不存在的路由也返回统一错误结构', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/not-found')
      .expect(404)
      .expect({
        code: 10001,
        message: '请求的资源不存在',
        data: null,
      });
  });

  it('全局 Zod 校验管线返回转换后的数据并包装成功响应', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/__architecture-test/echo')
      .send({ count: '3' })
      .expect(201)
      .expect({
        code: 0,
        message: 'success',
        data: { count: 3 },
      });
  });

  it('全局 Zod 校验失败返回 422 与统一业务错误码', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/__architecture-test/echo')
      .send({ count: 'not-a-number' })
      .expect(422)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 10000,
          message: '请求参数校验失败',
          data: [{ field: 'count' }],
        });
      });
  });

  it('演示接口创建成功并把 Zod 默认值传给 Service', async () => {
    demoNoteServiceMock.create.mockClear();

    await request(app.getHttpServer())
      .post('/api/v1/demo/notes')
      .send({ title: '  示例标题  ' })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 0,
          message: 'success',
          data: {
            id: demoNote.id,
            title: demoNote.title,
            isPublished: false,
          },
        });
      });

    expect(demoNoteServiceMock.create).toHaveBeenCalledWith({
      title: '示例标题',
      content: '',
      isPublished: false,
    });
  });

  it('演示接口列表会把分页参数转换后传给 Service', async () => {
    demoNoteServiceMock.list.mockClear();

    await request(app.getHttpServer())
      .get('/api/v1/demo/notes?page=2&size=5&isPublished=true')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 0,
          data: {
            total: 1,
            list: [{ id: demoNote.id }],
          },
        });
      });

    expect(demoNoteServiceMock.list).toHaveBeenCalledWith({
      page: 2,
      size: 5,
      isPublished: true,
    });
  });

  it('演示接口非法 UUID 会在进入 Controller 前被拦截', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/demo/notes/not-a-uuid')
      .expect(422)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 10000,
          message: '请求参数校验失败',
          data: [{ field: 'id' }],
        });
      });
  });

  it('Service 抛出 AppError 时演示接口返回统一 404', async () => {
    demoNoteServiceMock.getById.mockRejectedValueOnce(
      new AppError({
        code: ErrorCode.RESOURCE_NOT_FOUND,
        message: '示例记录不存在',
      }),
    );

    await request(app.getHttpServer())
      .get(`/api/v1/demo/notes/${demoNote.id}`)
      .expect(404)
      .expect({
        code: 10001,
        message: '示例记录不存在',
        data: null,
      });
  });

  it('演示接口删除成功返回 data=null', async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/demo/notes/${demoNote.id}`)
      .expect(200)
      .expect({
        code: 0,
        message: 'success',
        data: null,
      });
  });

  it('POST /api/v1/auth/register 是公开接口，并接收规范化后的注册参数', async () => {
    authServiceMock.register.mockClear();

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        username: '  Demo_User  ',
        phone: '138-0013-8000',
        displayName: '林晓',
        password: 'sprig1234',
      })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 0,
          message: 'success',
          data: { id: userOut.id, username: 'demo_user' },
        });
        expect(body.data).not.toHaveProperty('passwordHash');
      });

    expect(authServiceMock.register).toHaveBeenCalledWith({
      username: 'demo_user',
      phone: '13800138000',
      displayName: '林晓',
      password: 'sprig1234',
    });
  });

  it('POST /api/v1/auth/login 是公开接口并返回 accessToken + user', async () => {
    authServiceMock.login.mockClear();

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: '13800138000', password: 'sprig1234' })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 0,
          data: {
            accessToken: 'jwt-access-token',
            user: { id: userOut.id },
          },
        });
      });

    expect(authServiceMock.login).toHaveBeenCalledWith({
      username: '13800138000',
      password: 'sprig1234',
    });
  });

  it('GET /api/v1/auth/me 没有 Token 时由全局 Guard 返回 401', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .expect(401)
      .expect({
        code: 11001,
        message: '请先登录',
        data: null,
      });
  });

  it('GET /api/v1/auth/me 携带 Bearer Token 时返回当前安全用户', async () => {
    authTokenServiceMock.verifyAccessToken.mockClear();
    authTokenServiceMock.resolveAuthenticatedUser.mockClear();

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer valid-access-token')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          code: 0,
          data: { id: userOut.id, displayName: '林晓' },
        });
        expect(body.data).not.toHaveProperty('passwordHash');
      });

    expect(authTokenServiceMock.verifyAccessToken).toHaveBeenCalledWith(
      'valid-access-token',
    );
    expect(authTokenServiceMock.resolveAuthenticatedUser).toHaveBeenCalledWith(
      userEntity.id,
      'jti-e2e',
    );
  });

  it('PATCH /api/v1/user 只更新当前用户允许修改的资料字段', async () => {
    userServiceMock.updateProfile.mockClear();

    await request(app.getHttpServer())
      .patch('/api/v1/user')
      .set('Authorization', 'Bearer valid-access-token')
      .send({ displayName: '  新名称  ' })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ code: 0, data: { id: userOut.id } });
      });

    expect(userServiceMock.updateProfile).toHaveBeenCalledWith(userEntity.id, {
      displayName: '新名称',
    });
  });

  it('POST /api/v1/auth/logout 删除当前用户唯一登录会话', async () => {
    authServiceMock.logout.mockClear();

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', 'Bearer valid-access-token')
      .expect(200)
      .expect({ code: 0, message: 'success', data: null });

    expect(authServiceMock.logout).toHaveBeenCalledWith(userEntity.id);
  });
});
