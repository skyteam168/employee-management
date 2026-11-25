import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  ExamGradingDetail,
  ExamGradingListItem,
  ExamGradingPublishResult,
  ExamGradingSaveResult,
  ExamGradingSummary,
} from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  ExamGradingPublishDto,
  ExamGradingQueryDto,
  SaveExamGradingDto,
} from '../../modules/exam/dto/exam-grading.dto';
import { ExamGradingService } from '../../modules/exam/exam-grading.service';

/**
 * 阅卷与成绩发布（M3-06）。
 * - 列表 / 指标卡：`exam:attempt:read`（与作答进度同口径，数据范围沿用考试任务）；
 * - 阅卷详情与人工评分：`exam:attempt:grade`（详情含标准答案与解析，严禁下发给作答端）；
 * - 成绩发布：`exam:result:publish`。
 * 路由顺序：静态段 `publish` 声明在 `:id/...` 之前。
 */
@ApiTags('exam-grading')
@ApiBearerAuth()
@Controller('exam-grades')
export class ExamGradingController {
  constructor(private readonly service: ExamGradingService) {}

  @Get()
  @RequirePermissions(PERM.EXAM_ATTEMPT_READ)
  @ApiOperation({ summary: '阅卷列表（指标卡 + 分页；按人取最新一次作答）' })
  list(
    @Query() query: ExamGradingQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{
    summary: ExamGradingSummary;
    items: ExamGradingListItem[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    return this.service.list(query, auth);
  }

  @Get('summary')
  @RequirePermissions(PERM.EXAM_ATTEMPT_READ)
  @ApiOperation({ summary: '阅卷指标卡（待判分 / 待发布 / 已发布 / 平均分 / 及格率）' })
  summary(
    @Query() query: ExamGradingQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamGradingSummary> {
    return this.service.summary(query.taskId, auth);
  }

  @Post('publish')
  @RequirePermissions(PERM.EXAM_RESULT_PUBLISH)
  @Audit('exam', 'result:publish')
  @ApiOperation({ summary: '批量发布成绩（按任务一键发布，或勾选 attemptIds）' })
  publishBatch(
    @Body() dto: ExamGradingPublishDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamGradingPublishResult> {
    return this.service.publishBatch(dto, auth);
  }

  @Get(':id')
  @RequirePermissions(PERM.EXAM_ATTEMPT_GRADE)
  @ApiOperation({ summary: '阅卷详情（学员作答 + 标准答案 + 解析 + 评分表）' })
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: RequestAuth): Promise<ExamGradingDetail> {
    return this.service.detail(id, auth);
  }

  @Put(':id/scores')
  @RequirePermissions(PERM.EXAM_ATTEMPT_GRADE)
  @Audit('exam', 'attempt:grade')
  @ApiOperation({ summary: '保存人工评分（简答 / 实操题，含评语；全部评完即判分完成）' })
  saveScores(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveExamGradingDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamGradingSaveResult> {
    return this.service.saveScores(id, dto.items, auth);
  }

  @Post(':id/publish')
  @RequirePermissions(PERM.EXAM_RESULT_PUBLISH)
  @Audit('exam', 'result:publish')
  @ApiOperation({ summary: '单份发布成绩（判分完成后才可发布）' })
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamGradingPublishResult> {
    return this.service.publish(id, auth);
  }
}