import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { AuditService } from '../../core/audit/audit.service';
import { AuditQueryDto } from './dto/audit-query.dto';

@ApiTags('审计日志')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditLogController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions(PERM.AUDIT_READ)
  @ApiOperation({ summary: '审计日志分页查询（非 ALL 范围只能看本人记录）' })
  list(@Query() query: AuditQueryDto, @CurrentUser() auth: RequestAuth) {
    return this.auditService.list(
      {
        page: query.page ?? 1,
        pageSize: Math.min(query.pageSize ?? 20, 200),
        username: query.username,
        module: query.module,
        action: query.action,
        success: query.success,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
      },
      auth,
    );
  }

  @Get('modules')
  @RequirePermissions(PERM.AUDIT_READ)
  @ApiOperation({ summary: '已出现过的模块清单（筛选用）' })
  modules() {
    return this.auditService.modules();
  }

  @Get(':id')
  @RequirePermissions(PERM.AUDIT_READ)
  @ApiOperation({ summary: '审计日志详情（含脱敏后的入参）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.auditService.detail(id);
  }
}