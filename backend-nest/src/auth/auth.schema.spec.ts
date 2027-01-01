import { describe, expect, it } from '@jest/globals';
import { loginSchema, registerSchema } from './auth.schema';

describe('auth.schema', () => {
  it('用户名注册会清理空格并转小写', () => {
    const result = registerSchema.parse({
      username: '  Demo_User  ',
      phone: '',
      displayName: '',
      password: 'sprig1234',
    });

    expect(result.username).toBe('demo_user');
    expect(result.phone).toBeUndefined();
    expect(result.displayName).toBeUndefined();
  });

  it('只填写手机号也可以注册，并规范化手机号', () => {
    const result = registerSchema.parse({
      username: '',
      phone: '138-0013-8000',
      password: 'sprig1234',
    });

    expect(result.username).toBeUndefined();
    expect(result.phone).toBe('13800138000');
  });

  it('用户名和手机号同时为空时注册失败', () => {
    expect(
      registerSchema.safeParse({
        username: '',
        phone: '',
        password: 'sprig1234',
      }).success,
    ).toBe(false);
  });

  it('登录 Schema 固定使用 username 字段，值可以是手机号', () => {
    expect(
      loginSchema.parse({ username: '13800138000', password: 'sprig1234' }),
    ).toEqual({ username: '13800138000', password: 'sprig1234' });
  });

  it('登录用户名会清理首尾空格并统一转小写', () => {
    expect(
      loginSchema.parse({ username: '  Demo_User  ', password: 'sprig1234' }),
    ).toEqual({ username: 'demo_user', password: 'sprig1234' });
  });
});
