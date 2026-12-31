import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, type Observable } from 'rxjs';
import { createSuccessResponse, isApiResponse } from '../http/api-response';
import { SKIP_RESPONSE_WRAP } from '../http/skip-response-wrap.decorator';

/**
 * 普通 JSON 接口的统一成功响应拦截器。
 *
 * Controller 直接返回业务数据即可，这里自动包装为 { code: 0, message, data }。
 * 已经返回统一结构的接口不会重复包装；SSE 等流式接口可通过
 * @SkipResponseWrap() 明确跳过。
 */
@Injectable()
export class ResponseInterceptor implements NestInterceptor<unknown, unknown> {
  constructor(private readonly reflector: Reflector) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<unknown> {
    const skipWrap = this.reflector.getAllAndOverride<boolean>(
      SKIP_RESPONSE_WRAP,
      [context.getHandler(), context.getClass()],
    );

    if (skipWrap) {
      return next.handle();
    }

    return next.handle().pipe(
      map((data: unknown) => {
        if (isApiResponse(data)) {
          return data;
        }

        // undefined 统一转换为 null，保证前端拿到的数据结构稳定。
        return createSuccessResponse(data ?? null);
      }),
    );
  }
}
