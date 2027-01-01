import { Module } from '@nestjs/common';
import { UserController } from './user.controller';
import { UserService } from './user.service';

/**
 * 用户资料模块。
 *
 * 导出 UserService 供 AuthModule 单向依赖调用；AuthModule 不会反向暴露给本模块。
 */
@Module({
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})
export class UsersModule {}
