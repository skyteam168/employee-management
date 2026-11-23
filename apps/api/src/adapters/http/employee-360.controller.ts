import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Employee360View } from '@em/shared';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { Employee360Service } from '../../modules/employee-360/employee-360.service';

/**
 * 员工 360 视图（M1-04）。
 * 入口权限：employee:profile:read（档案是 360 的基础块）；
 * 技能 / 证书块在用例层按各自权限码返回 FORBIDDEN 占位，不使整个接口失败。
 * 只读接口，不写审计；档案详情内的敏感字段审计由 EmployeeService 负责。
 */
@ApiTags('员工 360 视图')
@ApiBearerAuth()
@Controller('employees/:employeeId/360')
export class Employee360Controller {
  constructor(private readonly service: Employee360Service) {}

  @Get()
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '员工 360 聚合视图（档案 + 技能 + 证书 + 考核/谈话/考试占位）' })
  overview(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<Employee360View> {
    return this.service.overview(employeeId, auth);
  }
}