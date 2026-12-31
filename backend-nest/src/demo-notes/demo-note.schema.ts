import { z } from 'zod';

/**
 * 示例模块的 HTTP 入参 Schema。
 *
 * 这里只负责 API 边界的格式校验和类型转换；真正的业务规则放在 Service。
 * Controller 通过 @Body({ schema }) / @Query({ schema }) 使用这些 Schema，
 * 全局 StandardSchemaValidationPipe 会在进入 Controller 前完成校验。
 */

/** 标题格式：去掉首尾空格后长度必须为 1～100。 */
const titleSchema = z
  .string()
  .trim()
  .min(1, '标题不能为空')
  .max(100, '标题不能超过 100 个字符');

/** 正文格式：允许空字符串，但最多 5000 个字符。 */
const contentSchema = z.string().max(5000, '内容不能超过 5000 个字符');

/** 创建示例记录请求体。 */
export const createDemoNoteSchema = z
  .object({
    title: titleSchema,
    content: contentSchema.default(''),
    isPublished: z.boolean().default(false),
  })
  .strict();

/** 更新示例记录请求体；所有字段可选，但至少要传一个字段。 */
export const updateDemoNoteSchema = z
  .object({
    title: titleSchema.optional(),
    content: contentSchema.optional(),
    isPublished: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.content !== undefined ||
      value.isPublished !== undefined,
    { message: '至少提供一个需要更新的字段' },
  );

/** 列表查询参数；page、size 会从 query 字符串自动转换为数字。 */
export const listDemoNotesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    size: z.coerce.number().int().min(1).max(100).default(20),
    // URL 查询参数只有字符串，因此这里显式把 "true" / "false" 转为 boolean。
    isPublished: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();

/** 路径参数整体 Schema；校验对象后错误详情能明确标出字段 id。 */
export const demoNoteParamsSchema = z.object({
  id: z.string().uuid('记录 ID 必须是合法的 UUID'),
});

/** 创建请求解析后的 TypeScript 类型。 */
export type CreateDemoNoteInput = z.infer<typeof createDemoNoteSchema>;

/** 更新请求解析后的 TypeScript 类型。 */
export type UpdateDemoNoteInput = z.infer<typeof updateDemoNoteSchema>;

/** 列表查询解析后的 TypeScript 类型。 */
export type ListDemoNotesQuery = z.infer<typeof listDemoNotesQuerySchema>;

/** 路径参数解析后的 TypeScript 类型。 */
export type DemoNoteParams = z.infer<typeof demoNoteParamsSchema>;
