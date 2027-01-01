import { z } from 'zod';
import type { UserOut } from '../users/user.presenter';

/** 空字符串按未填写处理，兼容前端可选输入框。 */
function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

/** 用户名注册与登录格式：小写、字母开头，只包含字母数字下划线。 */
const usernameSchema = z
  .string()
  .trim()
  .min(3, '用户名至少 3 个字符')
  .max(50, '用户名不能超过 50 个字符')
  .regex(
    /^[A-Za-z][A-Za-z0-9_]{2,49}$/,
    '用户名需以字母开头，只能包含字母、数字和下划线',
  )
  .transform((value) => value.toLowerCase());

/** 手机号格式；去掉空格和横线，允许 11 位手机号或带 + 的国际号码。 */
const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .refine((value) => /^\+?\d{6,20}$/.test(value), '手机号格式不正确');

/** 注册请求：用户名和手机号至少填一个。 */
export const registerSchema = z
  .object({
    username: z.preprocess(emptyStringToUndefined, usernameSchema.optional()),
    phone: z.preprocess(emptyStringToUndefined, phoneSchema.optional()),
    displayName: z.preprocess(
      emptyStringToUndefined,
      z
        .string()
        .trim()
        .min(1, '展示名称不能为空')
        .max(50, '展示名称不能超过 50 个字符')
        .optional(),
    ),
    // 密码不做 trim，首尾空格也是密码的一部分。
    password: z
      .string()
      .min(8, '密码至少 8 个字符')
      .max(100, '密码不能超过 100 个字符'),
  })
  .strict()
  .refine(
    (value) => value.username !== undefined || value.phone !== undefined,
    {
      message: '用户名和手机号至少填写一个',
    },
  );

/** 登录请求；username 字段的值可以是用户名或手机号。 */
export const loginSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(1, '用户名或手机号不能为空')
      .max(50, '用户名或手机号不能超过 50 个字符')
      // 用户名在数据库统一存小写，登录时也统一转小写；手机号转小写不受影响。
      .transform((value) => value.toLowerCase()),
    password: z
      .string()
      .min(1, '密码不能为空')
      .max(100, '密码不能超过 100 个字符'),
  })
  .strict();

/** 登录成功响应。 */
export interface AuthSession {
  accessToken: string;
  user: UserOut;
}

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
