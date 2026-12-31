import { HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { AppError } from '../errors/app-error';
import { ErrorCode } from '../errors/error-code';

/** Standard Schema 校验问题中可能出现的路径片段。 */
type ValidationPathSegment = PropertyKey | { readonly key: PropertyKey };

/** 格式化后的字段校验详情，结构与 Python 后端保持一致。 */
export interface ValidationIssueDetail {
  /** 出错的字段路径，例如 body.username 中的 username。 */
  field: string;
  /** 校验失败原因。 */
  message: string;
}

/** 把 Standard Schema 的 path 数组转换成点分隔字段名。 */
function formatIssuePath(
  path: ReadonlyArray<ValidationPathSegment> | undefined,
): string {
  if (!path || path.length === 0) {
    return 'request';
  }

  return path
    .map((segment) => {
      if (typeof segment === 'object' && segment !== null) {
        return String(segment.key);
      }
      return String(segment);
    })
    .join('.');
}

/**
 * 创建全局 Standard Schema 校验管道。
 *
 * Nest 12 原生支持 Zod 等 Standard Schema 库，Controller 只需要写：
 *   @Body({ schema: loginSchema }) body: LoginInput
 * 校验失败时这里统一抛出 VALIDATION_ERROR，由全局过滤器输出 422 响应，
 * 不再依赖 class-validator 和 DTO 装饰器。
 */
export function createStandardSchemaValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    // 返回 Zod transform 后的值，例如把 query 中的字符串页码转成 number。
    transform: true,
    // 未自定义 exceptionFactory 时作为兜底状态码；当前始终会转成 AppError。
    errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    exceptionFactory: (issues) => {
      const details: ValidationIssueDetail[] = issues.map((issue) => ({
        field: formatIssuePath(issue.path),
        message: issue.message,
      }));

      return new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '请求参数校验失败',
        data: details,
      });
    },
  });
}
