import { describe, expect, it, jest } from '@jest/globals';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { schema } from '../database/schema';
import type { UserEntity } from './user.model';
import { UserService } from './user.service';

const db = {
  select: jest.fn(),
  insert: jest.fn(),
  update: jest.fn(),
};

const service = new UserService(db as unknown as NodePgDatabase<typeof schema>);

describe('UserService', () => {
  it('用户名和手机号都不存在时拒绝创建用户', async () => {
    await expect(
      service.createUser({ passwordHash: 'hash', username: '', phone: '' }),
    ).rejects.toMatchObject({ code: 10000 });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('toPublicUser 永远不包含 passwordHash，并为展示名称提供兜底', () => {
    const user: UserEntity = {
      id: '7f78b4f8-ee33-4aa9-9be9-403346182e5a',
      username: null,
      phone: '13800138000',
      passwordHash: 'must-not-leak',
      displayName: null,
      avatarUrl: null,
      status: 'active',
      createdAt: new Date('2026-12-27T12:00:00.000Z'),
      updatedAt: new Date('2026-12-27T12:00:00.000Z'),
    };

    const output = service.toPublicUser(user);

    expect(output.displayName).toBe('13800138000');
    expect(output).not.toHaveProperty('passwordHash');
  });

  it('资料更新拒绝空对象', async () => {
    await expect(service.updateProfile('user-id', {})).rejects.toMatchObject({
      code: 10000,
    });
  });
});
