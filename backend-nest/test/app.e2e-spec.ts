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
import { AppError } from './../src/common/errors/app-error';
import { ErrorCode } from './../src/common/errors/error-code';
import type { AppConfig } from './../src/config/env';
import { DemoNoteService } from './../src/demo-notes/demo-note.service';

/** 校验测试请求 Schema；只在 E2E 测试控制器中使用，不属于业务接口。 */
const validationProbeSchema = z.object({
  count: z.coerce.number().int().min(1),
});

/** 仅用于验证全局 Pipe、Interceptor、Filter 能协同工作的测试控制器。 */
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
    typeof jest.fn<(...args: unknown[]) => Promise<unknown>>
  >;
  let demoNoteServiceMock: {
    create: AsyncTestMock;
    list: AsyncTestMock;
    getById: AsyncTestMock;
    update: AsyncTestMock;
    remove: AsyncTestMock;
  };

  const demoNote = {
    id: '7f78b4f8-ee33-4aa9-9be9-403346182e5a',
    title: '示例标题',
    content: '示例内容',
    isPublished: false,
    createdAt: new Date('2026-12-27T12:00:00.000Z'),
    updatedAt: new Date('2026-12-27T12:00:00.000Z'),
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

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationProbeController],
    })
      .overrideProvider(getDrizzleToken())
      .useValue({ execute: databaseExecuteMock })
      .overrideProvider(DemoNoteService)
      .useValue(demoNoteServiceMock)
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
});
