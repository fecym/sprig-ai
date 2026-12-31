import { describe, expect, it, jest } from '@jest/globals';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { ErrorCode } from '../common/errors/error-code';
import { schema } from '../database/schema';
import type { DemoNoteEntity } from './demo-note.model';
import { DemoNoteService } from './demo-note.service';

const noteId = '7f78b4f8-ee33-4aa9-9be9-403346182e5a';

/** 服务层测试使用的固定数据库记录。 */
const note: DemoNoteEntity = {
  id: noteId,
  title: '示例标题',
  content: '示例内容',
  isPublished: false,
  createdAt: new Date('2026-12-27T12:00:00.000Z'),
  updatedAt: new Date('2026-12-27T12:00:00.000Z'),
};

/** 把简化的 mock 对象断言成 Drizzle 类型，避免测试依赖真实 PostgreSQL。 */
function createService(db: unknown): DemoNoteService {
  return new DemoNoteService(db as NodePgDatabase<typeof schema>);
}

/** 构造 select 查询链；finalMethod 决定最终 await 时返回什么。 */
function createSelectChain(finalMethod: string, result: unknown) {
  const chain: Record<string, ReturnType<typeof jest.fn>> = {};
  for (const method of ['from', 'where', 'orderBy', 'limit', 'offset']) {
    chain[method] = jest.fn();
  }
  for (const method of ['from', 'where', 'orderBy', 'limit']) {
    chain[method]?.mockReturnValue(chain);
  }
  chain[finalMethod]?.mockResolvedValue(result);
  return chain;
}

describe('DemoNoteService', () => {
  it('list 并发查询总数和列表，并返回 { total, list }', async () => {
    const totalChain = createSelectChain('where', [{ total: 1 }]);
    const listChain = createSelectChain('offset', [note]);
    const select = jest
      .fn()
      .mockReturnValueOnce(totalChain)
      .mockReturnValueOnce(listChain);
    const service = createService({ select });

    const result = await service.list({ page: 2, size: 10 });

    expect(result).toEqual({ total: 1, list: [note] });
    expect(listChain.limit).toHaveBeenCalledWith(10);
    expect(listChain.offset).toHaveBeenCalledWith(10);
  });

  it('getById 查不到记录时抛出 RESOURCE_NOT_FOUND', async () => {
    const queryChain = createSelectChain('limit', []);
    const service = createService({
      select: jest.fn().mockReturnValue(queryChain),
    });

    await expect(service.getById(noteId)).rejects.toMatchObject({
      name: 'AppError',
      code: ErrorCode.RESOURCE_NOT_FOUND,
      message: '示例记录不存在',
    });
  });

  it('create 发现同名记录时抛出 RESOURCE_ALREADY_EXISTS，不执行插入', async () => {
    const duplicateChain = createSelectChain('limit', [{ id: noteId }]);
    const insert = jest.fn();
    const service = createService({
      select: jest.fn().mockReturnValue(duplicateChain),
      insert,
    });

    await expect(
      service.create({
        title: ' 示例标题 ',
        content: '',
        isPublished: false,
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.RESOURCE_ALREADY_EXISTS,
      message: '同名示例记录已存在',
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it('create 会把数据库唯一约束异常转换成业务异常', async () => {
    const uniqueError = Object.assign(new Error('duplicate key'), {
      code: '23505',
    });
    const emptyLookup = createSelectChain('limit', []);
    const returning = jest
      .fn<() => Promise<unknown>>()
      .mockRejectedValue(uniqueError);
    const insertChain = {
      values: jest.fn<(value: unknown) => unknown>(),
      returning,
    };
    insertChain.values.mockReturnValue(insertChain);
    const service = createService({
      select: jest.fn().mockReturnValue(emptyLookup),
      insert: jest.fn().mockReturnValue(insertChain),
    });

    await expect(
      service.create({ title: '新标题', content: '', isPublished: false }),
    ).rejects.toMatchObject({
      code: ErrorCode.RESOURCE_ALREADY_EXISTS,
    });
  });

  it('create 成功时清理标题并写入完整字段', async () => {
    const emptyLookup = createSelectChain('limit', []);
    const created = {
      ...note,
      title: '新标题',
      content: '正文',
      isPublished: true,
    };
    const returning = jest
      .fn<() => Promise<unknown>>()
      .mockResolvedValue([created]);
    const insertChain = {
      values: jest.fn<(value: unknown) => unknown>(),
      returning,
    };
    insertChain.values.mockReturnValue(insertChain);
    const service = createService({
      select: jest.fn().mockReturnValue(emptyLookup),
      insert: jest.fn().mockReturnValue(insertChain),
    });

    await expect(
      service.create({
        title: '  新标题  ',
        content: '正文',
        isPublished: true,
      }),
    ).resolves.toEqual(created);
    expect(insertChain.values).toHaveBeenCalledWith({
      title: '新标题',
      content: '正文',
      isPublished: true,
    });
  });
});
