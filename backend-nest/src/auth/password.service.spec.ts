import { describe, expect, it } from '@jest/globals';
import { PasswordService } from './password.service';

describe('PasswordService', () => {
  it('使用 Argon2id 哈希并正确校验密码', async () => {
    const service = new PasswordService();
    const hash = await service.hash('sprig1234');

    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(service.verify('sprig1234', hash)).resolves.toBe(true);
    await expect(service.verify('wrong-password', hash)).resolves.toBe(false);
    await expect(service.verify('sprig1234', 'broken-hash')).resolves.toBe(
      false,
    );
  });
});
