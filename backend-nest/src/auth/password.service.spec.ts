import { describe, expect, it } from '@jest/globals';
import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('使用 Argon2id 生成随机哈希，并能正确校验密码', async () => {
    const hash = await service.hash('sprig1234');

    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain('sprig1234');
    await expect(service.verify('sprig1234', hash)).resolves.toBe(true);
    await expect(service.verify('wrong-password', hash)).resolves.toBe(false);
  });

  it('损坏的哈希字符串按校验失败处理而不是抛异常', async () => {
    await expect(service.verify('sprig1234', 'not-a-hash')).resolves.toBe(
      false,
    );
  });
});
