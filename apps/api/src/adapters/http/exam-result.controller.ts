import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { ExamResultSummary } from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  ExamResultExportQueryDto,
  ExamResultQueryDto,
} from '../../modules/exam-result/dto/exam-result.dto';
import { ExamResultService } from '../../modules/exam-result/exam-result.service';

@ApiTags('考试成绩统计')
@ApiBearerAuth()
@Controller('exam-results')
export class ExamResultController {
  constructor(private readonly resultService: ExamResultService) {}

  @Get('summary')
  @RequirePermissions(PERM.EXAM_RESULT_READ)
  @ApiOperation({ summary: '成绩统计：KPI、得分率分布、趋势、任务维度（只算已发布成绩）' })
  summary(
    @Query() query: ExamResultQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamResultSummary> {
    return this.resultService.summary(query, auth);
  }

  @Get('export')
  @RequirePermissions(PERM.EXAM_RESULT_EXPORT)
  @Audit('exam', 'result:export')
  @ApiOperation({ summary: '导出成绩明细 CSV（UTF-8 BOM，受数据范围与 20000 行上限约束）' })
  async export(
    @Query() query: ExamResultExportQueryDto,
    @CurrentUser() auth: RequestAuth,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.resultService.exportCsv(query, auth);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="exam-results.csv"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }
}