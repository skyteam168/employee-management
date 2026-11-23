import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { DeptService } from '../../modules/dept/dept.service';
import { CreateDeptDto, UpdateDeptDto } from '../../modules/dept/dto/dept.dto';

@ApiTags('组织架构')
@ApiBearerAuth()
@Controller('depts')
export class DeptController {
  constructor(private readonly deptService: DeptService) {}

  @Get('tree')
  @RequirePermissions(PERM.DEPT_READ)
  @ApiOperation({ summary: '组织树（按数据范围裁剪，含各节点在册人数）' })
  tree(@CurrentUser() auth: RequestAuth) {
    return this.deptService.tree(auth);
  }

  @Get()
  @RequirePermissions(PERM.DEPT_READ)
  @ApiOperation({ summary: '组织平铺列表（用于下拉选择）' })
  list(@CurrentUser() auth: RequestAuth) {
    return this.deptService.flat(auth);
  }

  @Post()
  @RequirePermissions(PERM.DEPT_MANAGE)
  @ApiOperation({ summary: '新建组织节点' })
  create(@Body() dto: CreateDeptDto, @CurrentUser() auth: RequestAuth) {
    return this.deptService.create(dto, auth);
  }

  @Patch(':id')
  @RequirePermissions(PERM.DEPT_MANAGE)
  @ApiOperation({ summary: '编辑组织（改上级会级联重算子树路径）' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDeptDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.deptService.update(id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.DEPT_MANAGE)
  @ApiOperation({ summary: '删除组织（有下级或有员工时拒绝）' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.deptService.remove(id, auth);
  }
}