import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { RoleService } from '../../modules/role/role.service';
import {
  CreateRoleDto,
  SetRoleDataScopesDto,
  SetRolePermissionsDto,
  UpdateRoleDto,
} from '../../modules/role/dto/role.dto';

@ApiTags('角色与授权')
@ApiBearerAuth()
@Controller('roles')
export class RoleController {
  constructor(private readonly roleService: RoleService) {}

  @Get()
  @RequirePermissions(PERM.ROLE_READ)
  @ApiOperation({ summary: '角色列表（含权限数、用户数）' })
  list() {
    return this.roleService.list();
  }

  @Get(':id')
  @RequirePermissions(PERM.ROLE_READ)
  @ApiOperation({ summary: '角色详情（权限码 + 数据范围）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.roleService.detail(id);
  }

  @Post()
  @RequirePermissions(PERM.ROLE_MANAGE)
  @ApiOperation({ summary: '新建角色' })
  create(@Body() dto: CreateRoleDto, @CurrentUser() auth: RequestAuth) {
    return this.roleService.create(dto, auth);
  }

  @Patch(':id')
  @RequirePermissions(PERM.ROLE_MANAGE)
  @ApiOperation({ summary: '编辑角色' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.roleService.update(id, dto, auth);
  }

  @Post(':id/permissions')
  @RequirePermissions(PERM.ROLE_MANAGE)
  @ApiOperation({ summary: '覆盖式设置角色权限码（立即生效）' })
  setPermissions(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetRolePermissionsDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.roleService.setPermissions(id, dto, auth);
  }

  @Post(':id/data-scopes')
  @RequirePermissions(PERM.ROLE_MANAGE)
  @ApiOperation({ summary: '覆盖式设置角色数据范围（ALL / DEPT / SELF）' })
  setDataScopes(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetRoleDataScopesDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.roleService.setDataScopes(id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.ROLE_MANAGE)
  @ApiOperation({ summary: '删除角色（内置角色或仍有用户时拒绝）' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.roleService.remove(id, auth);
  }
}