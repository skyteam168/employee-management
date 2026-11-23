import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  DeptOption,
  EmployeeContractItem,
  EmployeeEducationItem,
  EmployeeEmergencyItem,
  EmployeeTransferItem,
} from '@em/shared';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import { Audit } from '../../core/decorators/audit.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { EmployeeProfileService } from '../../modules/employee/employee-profile.service';
import {
  CreateContractDto,
  CreateEducationDto,
  CreateEmergencyDto,
  CreateTransferDto,
  UpdateContractDto,
  UpdateEducationDto,
  UpdateEmergencyDto,
  UpdateTransferDto,
} from '../../modules/employee/dto/employee-profile.dto';

/**
 * 员工子表接口（M1-01）。
 * 读：employee:profile:read；写：employee:profile:update。
 * 所有路由都先过主档数据范围校验（service 内），越权返回 403。
 */
@ApiTags('员工档案-子表')
@ApiBearerAuth()
@Controller('employees/:employeeId')
export class EmployeeProfileController {
  constructor(private readonly service: EmployeeProfileService) {}

  // ===== 教育经历 =====
  @Get('educations')
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '教育经历列表' })
  listEducations(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeEducationItem[]> {
    return this.service.listEducations(employeeId, auth);
  }

  @Post('educations')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'create-education')
  @ApiOperation({ summary: '新增教育经历' })
  createEducation(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body() dto: CreateEducationDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeEducationItem> {
    return this.service.createEducation(employeeId, dto, auth);
  }

  @Patch('educations/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'update-education')
  @ApiOperation({ summary: '修改教育经历' })
  updateEducation(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateEducationDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeEducationItem> {
    return this.service.updateEducation(employeeId, id, dto, auth);
  }

  @Delete('educations/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'delete-education')
  @ApiOperation({ summary: '删除教育经历' })
  removeEducation(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ deleted: true }> {
    return this.service.removeEducation(employeeId, id, auth);
  }

  // ===== 合同 =====
  @Get('contracts')
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '合同列表' })
  listContracts(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeContractItem[]> {
    return this.service.listContracts(employeeId, auth);
  }

  @Post('contracts')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'create-contract')
  @ApiOperation({ summary: '新增合同' })
  createContract(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body() dto: CreateContractDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeContractItem> {
    return this.service.createContract(employeeId, dto, auth);
  }

  @Patch('contracts/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'update-contract')
  @ApiOperation({ summary: '修改合同' })
  updateContract(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateContractDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeContractItem> {
    return this.service.updateContract(employeeId, id, dto, auth);
  }

  @Delete('contracts/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'delete-contract')
  @ApiOperation({ summary: '删除合同' })
  removeContract(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ deleted: true }> {
    return this.service.removeContract(employeeId, id, auth);
  }

  // ===== 厂内调动 =====
  @Get('transfers')
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '厂内调动历史' })
  listTransfers(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeTransferItem[]> {
    return this.service.listTransfers(employeeId, auth);
  }

  @Post('transfers')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'create-transfer')
  @ApiOperation({ summary: '新增调动（写历史并同步主档部门）' })
  createTransfer(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body() dto: CreateTransferDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeTransferItem> {
    return this.service.createTransfer(employeeId, dto, auth);
  }

  @Patch('transfers/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'update-transfer')
  @ApiOperation({ summary: '修改调动记录（不回改主档部门）' })
  updateTransfer(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTransferDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeTransferItem> {
    return this.service.updateTransfer(employeeId, id, dto, auth);
  }

  @Delete('transfers/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'delete-transfer')
  @ApiOperation({ summary: '删除调动记录（不回改主档部门）' })
  removeTransfer(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ deleted: true }> {
    return this.service.removeTransfer(employeeId, id, auth);
  }

  // ===== 紧急联系人 =====
  @Get('emergencies')
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '紧急联系人列表' })
  listEmergencies(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeEmergencyItem[]> {
    return this.service.listEmergencies(employeeId, auth);
  }

  @Post('emergencies')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'create-emergency')
  @ApiOperation({ summary: '新增紧急联系人' })
  createEmergency(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body() dto: CreateEmergencyDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeEmergencyItem> {
    return this.service.createEmergency(employeeId, dto, auth);
  }

  @Patch('emergencies/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'update-emergency')
  @ApiOperation({ summary: '修改紧急联系人' })
  updateEmergency(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateEmergencyDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeEmergencyItem> {
    return this.service.updateEmergency(employeeId, id, dto, auth);
  }

  @Delete('emergencies/:id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @Audit('employee', 'delete-emergency')
  @ApiOperation({ summary: '删除紧急联系人' })
  removeEmergency(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ deleted: true }> {
    return this.service.removeEmergency(employeeId, id, auth);
  }
}

/** 调动表单的部门下拉（按当前账号数据范围过滤，避免越权写别的部门） */
@ApiTags('员工档案-子表')
@ApiBearerAuth()
@Controller('employee-options')
export class EmployeeProfileOptionsController {
  constructor(private readonly service: EmployeeProfileService) {}

  @Get('transfer-depts')
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '调动可选部门（当前数据范围内）' })
  transferDepts(@CurrentUser() auth: RequestAuth): Promise<DeptOption[]> {
    return this.service.deptOptions(auth);
  }
}