import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  CertificateExpiryResult,
  CertificateItem,
  EmployeeSkillItem,
} from '@em/shared';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import { Audit } from '../../core/decorators/audit.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { EmployeeSkillService } from '../../modules/employee-skill/employee-skill.service';
import {
  CertificateExpiryQueryDto,
  CreateCertificateDto,
  UpdateCertificateDto,
  UpsertEmployeeSkillDto,
} from '../../modules/employee-skill/dto/employee-skill.dto';

/**
 * 员工技能评定（M1-06）。
 * 读：employee:skill:read；写：employee:skill:update。
 * 保存按「员工 + 技能」upsert，接口返回该员工最新完整清单，前端直接替换本地列表。
 */
@ApiTags('员工技能')
@ApiBearerAuth()
@Controller('employees/:employeeId/skills')
export class EmployeeSkillController {
  constructor(private readonly service: EmployeeSkillService) {}

  @Get()
  @RequirePermissions(PERM.SKILL_READ)
  @ApiOperation({ summary: '员工技能清单（含岗位应达等级与缺口标记）' })
  list(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeSkillItem[]> {
    return this.service.listSkills(employeeId, auth);
  }

  @Put()
  @RequirePermissions(PERM.SKILL_UPDATE)
  @Audit('employee', 'save-skill')
  @ApiOperation({ summary: '录入/修改技能评定（同技能覆盖）' })
  upsert(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body() dto: UpsertEmployeeSkillDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeSkillItem[]> {
    return this.service.upsertSkill(employeeId, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.SKILL_UPDATE)
  @Audit('employee', 'delete-skill')
  @ApiOperation({ summary: '删除技能评定' })
  async remove(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ ok: true }> {
    await this.service.removeSkill(employeeId, id, auth);
    return { ok: true };
  }
}

/**
 * 员工证书（M1-06）。
 * 读：employee:certificate:read；写：employee:certificate:update。
 */
@ApiTags('员工证书')
@ApiBearerAuth()
@Controller('employees/:employeeId/certificates')
export class EmployeeCertificateController {
  constructor(private readonly service: EmployeeSkillService) {}

  @Get()
  @RequirePermissions(PERM.CERT_READ)
  @ApiOperation({ summary: '员工证书清单（含到期天数与状态）' })
  list(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<CertificateItem[]> {
    return this.service.listCertificates(employeeId, auth);
  }

  @Post()
  @RequirePermissions(PERM.CERT_UPDATE)
  @Audit('employee', 'create-certificate')
  @ApiOperation({ summary: '新增证书' })
  create(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body() dto: CreateCertificateDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<CertificateItem[]> {
    return this.service.createCertificate(employeeId, dto, auth);
  }

  @Patch(':id')
  @RequirePermissions(PERM.CERT_UPDATE)
  @Audit('employee', 'update-certificate')
  @ApiOperation({ summary: '修改证书' })
  update(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCertificateDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<CertificateItem[]> {
    return this.service.updateCertificate(employeeId, id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.CERT_UPDATE)
  @Audit('employee', 'delete-certificate')
  @ApiOperation({ summary: '删除证书' })
  async remove(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ ok: true }> {
    await this.service.removeCertificate(employeeId, id, auth);
    return { ok: true };
  }
}

/** 证书到期提醒（跨员工），受数据范围约束 */
@ApiTags('员工证书')
@ApiBearerAuth()
@Controller('certificates')
export class CertificateAlertController {
  constructor(private readonly service: EmployeeSkillService) {}

  @Get('expiring')
  @RequirePermissions(PERM.CERT_READ)
  @ApiOperation({ summary: '证书到期提醒（过期 / 30 / 60 / 90 天）' })
  expiring(
    @Query() query: CertificateExpiryQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<CertificateExpiryResult> {
    return this.service.expiring(query, auth);
  }
}