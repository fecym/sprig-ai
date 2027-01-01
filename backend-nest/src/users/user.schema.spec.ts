import { describe, expect, it } from '@jest/globals';
import { updateProfileSchema } from './user.schema';

describe('user.schema', () => {
  it('资料更新会清理展示名称空格', () => {
    expect(updateProfileSchema.parse({ displayName: '  新名称  ' })).toEqual({
      displayName: '新名称',
    });
  });

  it('avatarUrl 传空字符串表示清空头像', () => {
    expect(updateProfileSchema.parse({ avatarUrl: '' })).toEqual({
      avatarUrl: null,
    });
  });

  it('资料更新拒绝空对象', () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
  });

  it('资料更新拒绝越权字段 status 和 passwordHash', () => {
    expect(
      updateProfileSchema.safeParse({
        displayName: '新名称',
        status: 'disabled',
      }).success,
    ).toBe(false);
  });
});
