import { describe, expect, it } from '@jest/globals';
import {
  createDemoNoteSchema,
  demoNoteParamsSchema,
  listDemoNotesQuerySchema,
  updateDemoNoteSchema,
} from './demo-note.schema';

describe('demo-note.schema', () => {
  it('创建 Schema 会清理标题空格并补充默认值', () => {
    const result = createDemoNoteSchema.parse({ title: '  第一条示例  ' });

    expect(result).toEqual({
      title: '第一条示例',
      content: '',
      isPublished: false,
    });
  });

  it('更新 Schema 拒绝空对象', () => {
    const result = updateDemoNoteSchema.safeParse({});

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        '至少提供一个需要更新的字段',
      );
    }
  });

  it('列表 Schema 会把 query 字符串转换为数字和布尔值', () => {
    const result = listDemoNotesQuerySchema.parse({
      page: '2',
      size: '10',
      isPublished: 'true',
    });

    expect(result).toEqual({ page: 2, size: 10, isPublished: true });
  });

  it('列表 Schema 对缺省参数使用 page=1、size=20', () => {
    expect(listDemoNotesQuerySchema.parse({})).toEqual({
      page: 1,
      size: 20,
      isPublished: undefined,
    });
  });

  it('路径 ID Schema 拒绝非 UUID', () => {
    expect(demoNoteParamsSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(
      false,
    );
  });
});
