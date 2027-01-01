import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { UserOut } from '../users/user.presenter';
import { AuthService } from './auth.service';
import {
  loginSchema,
  registerSchema,
  type AuthSession,
  type LoginInput,
  type RegisterInput,
} from './auth.schema';
import { CurrentUser } from './current-user.decorator';
import { Public } from './public.decorator';

/**
 * 认证接口 Controller。
 *
 * 注册和登录是公开接口；me 和 logout 走全局 JwtAuthGuard。
 */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: '用户注册' })
  @ApiCreatedResponse({ description: '注册成功' })
  register(
    @Body({ schema: registerSchema })
    input: RegisterInput,
  ): Promise<UserOut> {
    return this.authService.register(input);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '用户名或手机号登录' })
  @ApiOkResponse({ description: '登录成功' })
  login(
    @Body({ schema: loginSchema })
    input: LoginInput,
  ): Promise<AuthSession> {
    return this.authService.login(input);
  }

  @Get('me')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: '查询当前登录用户' })
  @ApiOkResponse({ description: '查询成功' })
  me(@CurrentUser() currentUser: UserOut): UserOut {
    return currentUser;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: '退出当前登录会话' })
  @ApiOkResponse({ description: '退出成功' })
  async logout(@CurrentUser() currentUser: UserOut): Promise<null> {
    await this.authService.logout(currentUser.id);
    return null;
  }
}
