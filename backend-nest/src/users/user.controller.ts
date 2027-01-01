import { Body, Controller, Patch } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import type { UserOut } from './user.presenter';
import { UserService } from './user.service';
import { updateProfileSchema, type UpdateProfileInput } from './user.schema';

/**
 * 当前登录用户的资料接口。
 *
 * 全局 JwtAuthGuard 会先完成认证，Controller 只获取 @CurrentUser() 并调用 Service。
 * 这里不提供公开的用户列表、删除用户或创建用户接口，注册统一走 /auth/register。
 */
@ApiTags('user')
@ApiBearerAuth('access-token')
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Patch()
  @ApiOperation({ summary: '更新当前用户资料' })
  @ApiOkResponse({ description: '更新成功' })
  updateProfile(
    @CurrentUser() currentUser: UserOut,
    @Body({ schema: updateProfileSchema })
    input: UpdateProfileInput,
  ) {
    return this.userService.updateProfile(currentUser.id, input);
  }
}
