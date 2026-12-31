import type { ArgumentMetadata } from '@nestjs/common';
import { describe, expect, it } from '@jest/globals';
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import { ErrorCode } from '../errors/error-code';
import { createStandardSchemaValidationPipe } from './create-validation-pipe';

describe('StandardSchemaValidationPipe', () => {
  it('校验失败时抛出统一 AppError 并返回字段级错误详情', async () => {
    const pipe = createStandardSchemaValidationPipe();
    const schema = z.object({
      username: z.string().min(3, '用户名至少 3 个字符'),
    });
    const metadata: ArgumentMetadata = {
      type: 'body',
      metatype: Object,
      data: '',
      schema,
    };

    await expect(
      pipe.transform({ username: 'ab' }, metadata),
    ).rejects.toMatchObject({
      name: 'AppError',
      code: ErrorCode.VALIDATION_ERROR,
      message: '请求参数校验失败',
      data: [{ field: 'username', message: '用户名至少 3 个字符' }],
    });
  });

  it('校验成功后返回 schema transform 后的值', async () => {
    const pipe = createStandardSchemaValidationPipe();
    const schema = z.object({
      page: z.coerce.number().int().min(1),
    });
    const metadata: ArgumentMetadata = {
      type: 'query',
      metatype: Object,
      data: '',
      schema,
    };

    await expect(pipe.transform({ page: '2' }, metadata)).resolves.toEqual({
      page: 2,
    });
  });

  it('抛出的异常确实是 AppError 类型', async () => {
    const pipe = createStandardSchemaValidationPipe();
    const metadata: ArgumentMetadata = {
      type: 'body',
      metatype: Object,
      data: '',
      schema: z.object({ name: z.string() }),
    };

    await expect(pipe.transform({}, metadata)).rejects.toBeInstanceOf(AppError);
  });
});
