import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import type { AppConfig } from '../config/env';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { AuthTokenService } from './auth-token.service';
import { PasswordService } from './password.service';

/**
 * 鉴权模块。
 *
 * 依赖方向：AuthModule -> UsersModule。
 * - AuthService 编排注册/登录/退出；
 * - AuthTokenService 管理 JWT 和 user_tokens；
 * - JwtAuthGuard 作为 APP_GUARD 全局保护所有未标记 @Public() 的接口。
 */
@Module({
  imports: [
    UsersModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => ({
        secret: configService.getOrThrow('JWT_SECRET_KEY'),
        signOptions: {
          algorithm: 'HS256',
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    PasswordService,
    AuthTokenService,
    AuthService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
  // 后续管理员禁用用户时可导入 AuthModule 并调用 revoke。
  exports: [AuthTokenService],
})
export class AuthModule {}
