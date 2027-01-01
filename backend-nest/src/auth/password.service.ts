import { Injectable } from '@nestjs/common';
import argon2, { HashOptions } from 'argon2';

/**
 * 密码哈希服务。
 *
 * 使用 Argon2id（OWASP 推荐的低内存基线）：
 * - 每次哈希自动生成随机 salt；
 * - 数据库只保存编码后的哈希字符串；
 * - 任何日志、异常和接口响应都不能包含明文密码。
 */
@Injectable()
export class PasswordService {
  /** 把明文密码转换为 Argon2id 哈希。 */
  async hash(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    } as HashOptions);
  }

  /** 校验明文密码与数据库中的哈希是否匹配；损坏的哈希按校验失败处理。 */
  async verify(password: string, hash: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }
}
