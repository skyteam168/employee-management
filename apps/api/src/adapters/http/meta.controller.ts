import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, hasPermission, type CurrentUser, type PermissionDef } from '@em/shared';
import { CurrentUser as CurrentUserDecorator } from '../../core/decorators/current-user.decorator';
import { APP_VERSION } from '../../core/app-version';
import { Public } from '../../core/decorators/public.decorator';
import type { RequestAuth } from '../../core/context/auth-context';

interface PermissionGroup {
  module: string;
  items: PermissionDef[];
}

@ApiTags('元数据')
@Controller('meta')
export class MetaController {
  @Public()
  @Get('health')
  @ApiOperation({ summary: '健康检查（免登录）' })
  health(): { status: string; time: string; version: string } {
    return { status: 'ok', time: new Date().toISOString(), version: APP_VERSION };
  }

  @Get('permissions')
  @ApiBearerAuth()
  @ApiOperation({ summary: '全部权限码（按模块分组，供角色授权界面）' })
  permissions(): PermissionGroup[] {
    const groups = new Map<string, PermissionDef[]>();
    for (const permission of PERMISSIONS) {
      const list = groups.get(permission.module) ?? [];
      list.push(permission);
      groups.set(permission.module, list);
    }
    return [...groups.entries()].map(([module, items]) => ({ module, items }));
  }

  @Get('menus')
  @ApiBearerAuth()
  @ApiOperation({ summary: '当前用户可见菜单（前端动态路由用）' })
  menus(@CurrentUserDecorator() auth: RequestAuth) {
    return PERMISSIONS.filter(
      (permission) =>
        permission.type === 'MENU' && hasPermission(auth.permissions, permission.code),
    ).sort((a, b) => a.sortOrder - b.sortOrder);
  }

  @Get('profile')
  @ApiBearerAuth()
  @ApiOperation({ summary: '当前身份快照（等价 /auth/me，供前端启动时探活）' })
  profile(@CurrentUserDecorator() auth: RequestAuth): CurrentUser {
    return {
      id: auth.userId,
      username: auth.username,
      displayName: auth.displayName,
      employeeId: auth.employeeId,
      roles: auth.roles,
      permissions: auth.permissions,
      dataScopes: auth.dataScopes,
      scopedDeptIds: auth.scope.all ? undefined : auth.scope.deptIds,
    };
  }
}