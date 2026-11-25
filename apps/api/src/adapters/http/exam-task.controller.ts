import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  ExamTaskDetail,
  ExamTaskListItem,
  ExamTaskParticipantItem,
  ExamTaskSummary,
  ExamTaskTargetPreviewResult,
  PageResult,
} from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  CreateExamTaskDto,
  ExamTaskParticipantQueryDto,
  ExamTaskQueryDto,
  ExamTaskVersionDto,
  PreviewExamTaskTargetsDto,
  UpdateExamTaskDto,
} from '../../modules/exam/dto/exam-task.dto';
import { ExamTaskService } from '../../modules/exam/exam-task.service';

/**
 * 考试下发接口（M3-04）。
 * 权限：exam:task:read 查看（列表/指标卡/详情/参与人）/ manage 下发维护（新增/修改/发布/撤回/关闭/删除）。
 * 数据范围：全量用户看全厂，其余按目标部门、参与人部门与本人过滤（见 ExamTaskService）。
 * 路由顺序：静态段 `stats`、`next-code`、`preview-participants` 声明在 `:id` 之前。
 */
@ApiTags('exam-task')
@ApiBearerAuth()
@Controller('exam-tasks')
export class ExamTaskController {
  constructor(private readonly service: ExamTaskService) {}

  @Get()
  @RequirePermissions(PERM.EXAM_TASK_READ)
  @ApiOperation({ summary: '考试任务列表（分页；编号/名称关键字、状态、时间窗筛选）' })
  list(@Query() query: ExamTaskQueryDto, @CurrentUser() auth: RequestAuth): Promise<PageResult<ExamTaskListItem>> {
    return this.service.list(query, auth);
  }

  @Get('stats')
  @RequirePermissions(PERM.EXAM_TASK_READ)
  @ApiOperation({ summary: '考试任务指标卡（与列表同口径：总量、草稿/已发布/已结束、进行中、待开始、参与人合计、平均作答上限）' })
  stats(@Query() query: ExamTaskQueryDto, @CurrentUser() auth: RequestAuth): Promise<ExamTaskSummary> {
    return this.service.summary(query, auth);
  }

  @Get('next-code')
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @ApiOperation({ summary: '下一个任务编号（T-年份-四位序号）' })
  nextCode(): Promise<string> {
    return this.service.nextCode();
  }

  @Post('preview-participants')
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @ApiOperation({ summary: '试算下发目标会圈到多少人（不落库）' })
  previewTargets(
    @Body() dto: PreviewExamTaskTargetsDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamTaskTargetPreviewResult> {
    return this.service.previewTargets(dto, auth);
  }

  @Get(':id')
  @RequirePermissions(PERM.EXAM_TASK_READ)
  @ApiOperation({ summary: '考试任务详情（试卷摘要 + 下发目标）' })
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: RequestAuth): Promise<ExamTaskDetail> {
    return this.service.detail(id, auth);
  }

  @Get(':id/participants')
  @RequirePermissions(PERM.EXAM_TASK_READ)
  @ApiOperation({ summary: '参与人分页（工号/姓名/部门关键字；含剩余作答次数）' })
  participants(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ExamTaskParticipantQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<PageResult<ExamTaskParticipantItem>> {
    return this.service.participants(id, query, auth);
  }

  @Post()
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @Audit('exam', 'task:create')
  @ApiOperation({ summary: '新建考试任务（草稿；生成参与人快照）' })
  create(@Body() dto: CreateExamTaskDto, @CurrentUser() auth: RequestAuth): Promise<ExamTaskDetail> {
    return this.service.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @Audit('exam', 'task:update')
  @ApiOperation({ summary: '修改考试任务（仅草稿；目标与参与人整体覆盖）' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExamTaskDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamTaskDetail> {
    return this.service.update(auth, id, dto);
  }

  @Post(':id/publish')
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @Audit('exam', 'task:publish')
  @ApiOperation({ summary: '发布考试（目标与时间窗冻结，重算参与人）' })
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExamTaskVersionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamTaskDetail> {
    return this.service.publish(auth, id, dto.version);
  }

  @Post(':id/withdraw')
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @Audit('exam', 'task:withdraw')
  @ApiOperation({ summary: '撤回考试（仅开始前，回到草稿）' })
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExamTaskVersionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamTaskDetail> {
    return this.service.withdraw(auth, id, dto.version);
  }

  @Post(':id/close')
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @Audit('exam', 'task:close')
  @ApiOperation({ summary: '关闭考试（提前结束，终态）' })
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExamTaskVersionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamTaskDetail> {
    return this.service.close(auth, id, dto.version);
  }

  @Delete(':id')
  @RequirePermissions(PERM.EXAM_TASK_MANAGE)
  @Audit('exam', 'task:delete')
  @ApiOperation({ summary: '删除考试任务（仅草稿，软删）' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ExamTaskVersionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ id: string }> {
    return this.service.remove(auth, id, query.version);
  }
}