import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { UserService } from '../../modules/user/user.service';
import {
  AssignRolesDto,
  CreateUserDto,
  ResetPasswordDto,
  UpdateUserDto,
  UserQueryDto,
} from '../../modules/user/dto/user.dto';

@ApiTags('用户管理')
@ApiBearerAuth()
@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get()
  @RequirePermissions(PERM.USER_READ)
  @ApiOperation({ summary: '用户分页列表（含角色）' })
  list(@Query() query: UserQueryDto) {
    return this.userService.list(query);
  }

  @Get(':id')
  @RequirePermissions(PERM.USER_READ)
  @ApiOperation({ summary: '用户详情' })
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.userService.detail(id);
  }

  @Post()
  @RequirePermissions(PERM.USER_CREATE)
  @ApiOperation({ summary: '创建用户并分配角色' })
  create(@Body() dto: CreateUserDto, @CurrentUser() auth: RequestAuth) {
    return this.userService.create(dto, auth);
  }

  @Patch(':id')
  @RequirePermissions(PERM.USER_UPDATE)
  @ApiOperation({ summary: '编辑用户基本信息 / 启停用' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.userService.update(id, dto, auth);
  }

  @Post(':id/reset-password')
  @RequirePermissions(PERM.USER_RESET_PASSWORD)
  @ApiOperation({ summary: '重置密码（同时解除锁定）' })
  resetPassword(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ResetPasswordDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.userService.resetPassword(id, dto, auth);
  }

  @Post(':id/roles')
  @RequirePermissions(PERM.USER_UPDATE)
  @ApiOperation({ summary: '覆盖式设置用户角色（立即生效）' })
  assignRoles(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AssignRolesDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.userService.assignRoles(id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.USER_UPDATE)
  @ApiOperation({ summary: '删除用户（软删除，不能删自己）' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.userService.remove(id, auth);
  }
}