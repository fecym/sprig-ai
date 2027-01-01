import { z } from 'zod';

/** 空字符串按“未提供”处理，方便前端可选输入框提交。 */
function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

/** 空字符串表示清空 avatarUrl；不传则保持原值。 */
function emptyStringToNull(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }
  return value;
}

/** 当前用户资料更新请求；只允许修改展示名称和头像。 */
export const updateProfileSchema = z
  .object({
    displayName: z.preprocess(
      emptyStringToUndefined,
      z
        .string()
        .trim()
        .min(1, '展示名称不能为空')
        .max(50, '展示名称不能超过 50 个字符')
        .optional(),
    ),
    avatarUrl: z.preprocess(
      emptyStringToNull,
      z
        .string()
        .trim()
        .max(500, '头像地址不能超过 500 个字符')
        .nullable()
        .optional(),
    ),
  })
  .strict()
  .refine(
    (value) => value.displayName !== undefined || value.avatarUrl !== undefined,
    { message: '至少提供一个需要更新的字段' },
  );

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
