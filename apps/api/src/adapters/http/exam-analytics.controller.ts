import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ExamKnowledgeHeatmapSummary } from '@em/shared';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { ExamKnowledgeHeatmapQueryDto } from '../../modules/exam-analytics/dto/exam-analytics.dto';
import { ExamAnalyticsService } from '../../modules/exam-analytics/exam-analytics.service';

/**
 * 考试分析（M4-02）：知识点掌握热力图。只读查询，不写审计（与 M4-01 summary 一致）。
 */
@ApiTags('考试分析')
@ApiBearerAuth()
@Controller('analytics/exam')
export class ExamAnalyticsController {
  constructor(private readonly analyticsService: ExamAnalyticsService) {}

  @Get('knowledge-heatmap')
  @RequirePermissions(PERM.ANALYTICS_EXAM_READ)
  @ApiOperation({ summary: '知识点掌握热力图：KPI + 知识点 × 维度矩阵 + 薄弱榜（只算已发布已判分成绩）' })
  knowledgeHeatmap(
    @Query() query: ExamKnowledgeHeatmapQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamKnowledgeHeatmapSummary> {
    return this.analyticsService.knowledgeHeatmap(query, auth);
  }
}