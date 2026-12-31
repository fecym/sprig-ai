import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';
import { firstValueFrom, of } from 'rxjs';
import { ResponseInterceptor } from './response.interceptor';
import { SkipResponseWrap } from '../http/skip-response-wrap.decorator';

/** 构造只包含 ResponseInterceptor 所需字段的执行上下文。 */
function createContext(handler: () => void): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => class TestController {},
  } as unknown as ExecutionContext;
}

/** 构造返回指定数据的 CallHandler。 */
function createNextHandler(value: unknown): CallHandler<unknown> {
  return {
    handle: () => of(value),
  };
}

describe('ResponseInterceptor', () => {
  const interceptor = new ResponseInterceptor(new Reflector());

  it('把普通业务数据包装成统一成功结构', async () => {
    const result = await firstValueFrom(
      interceptor.intercept(
        createContext(() => undefined),
        createNextHandler({ id: 'user-1' }),
      ),
    );

    expect(result).toEqual({
      code: 0,
      message: 'success',
      data: { id: 'user-1' },
    });
  });

  it('undefined 响应统一转换为 null', async () => {
    const result = await firstValueFrom(
      interceptor.intercept(
        createContext(() => undefined),
        createNextHandler(undefined),
      ),
    );

    expect(result).toEqual({ code: 0, message: 'success', data: null });
  });

  it('已经符合统一结构时不重复包装', async () => {
    const existing = { code: 0, message: '已处理', data: ['a'] };
    const result = await firstValueFrom(
      interceptor.intercept(
        createContext(() => undefined),
        createNextHandler(existing),
      ),
    );

    expect(result).toBe(existing);
  });

  it('标注 SkipResponseWrap 后原样返回，供 SSE 或文件流使用', async () => {
    const handler = () => undefined;
    SkipResponseWrap()(handler, 'testHandler', {
      value: handler,
      writable: true,
      enumerable: false,
      configurable: true,
    });

    const streamMarker = { raw: true };
    const result = await firstValueFrom(
      interceptor.intercept(
        createContext(handler),
        createNextHandler(streamMarker),
      ),
    );

    expect(result).toBe(streamMarker);
  });
});
