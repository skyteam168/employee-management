import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { EmployeeGrowthCurve, EmployeeRankingSummary } from '@em/shared';
import type { RequestAuth } from '../../core/context/auth-context';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import { PERM } from '../../core/permissions';
import {
  EmployeeGrowthQueryDto,
  EmployeeRankingExportQueryDto,
  EmployeeRankingQueryDto,
} from '../../modules/employee-analytics/dto/employee-analytics.dto';
import { EmployeeAnalyticsService } from '../../modules/employee-analytics/employee-analytics.service';

/**
 * 人员分析（M4-03）：车间/班组排名 + 个人成长曲线 + 排名明细导出。
 * 读接口不写审计（与 M4-01 summary / M4-02 热力图一致），导出写审计（与 M4-01 export 一致）。
 * 数据范围由 `examTaskScopeWhere()` + 员工部门子树裁剪，普通员工无 601 权限。
 */
@ApiTags('人员分析')
@ApiBearerAuth()
@Controller('analytics/employee')
export class EmployeeAnalyticsController {
  constructor(private readonly analyticsService: EmployeeAnalyticsService) {}

  @Get('ranking')
  @RequirePermissions(PERM.ANALYTICS_EMPLOYEE_READ)
  @ApiOperation({
    summary: '车间/班组排名 + 个人榜：得分率排序，通过率/参与率/考核均分仅展示，minSample 只约束组织层级',
  })
  ranking(
    @Query() query: EmployeeRankingQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeRankingSummary> {
    return this.analyticsService.ranking(query, auth);
  }

  @Get('growth')
  @RequirePermissions(PERM.ANALYTICS_EMPLOYEE_READ)
  @ApiOperation({ summary: '个人成长曲线：逐场得分率 + 班组/全厂基准线 + 趋势摘要（不足 2 点标数据不足）' })
  growth(
    @Query() query: EmployeeGrowthQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeGrowthCurve> {
    return this.analyticsService.growth(query, auth);
  }

  @Get('ranking/export')
  @RequirePermissions(PERM.ANALYTICS_EXPORT)
  @Audit('analytics', 'employee:ranking:export')
  @ApiOperation({ summary: '导出排名明细 CSV（UTF-8 BOM，受数据范围与 20000 行上限约束）' })
  async export(
    @Query() query: EmployeeRankingExportQueryDto,
    @CurrentUser() auth: RequestAuth,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.analyticsService.exportCsv(query, auth);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="employee-ranking.csv"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }
}