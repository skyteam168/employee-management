import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  ExamAnswerSaveResult,
  ExamAttemptEventReportResult,
  ExamAttemptEventsResult,
  ExamAttemptHeartbeatResult,
  ExamAttemptProgressResult,
  ExamAttemptSession,
  ExamAttemptSubmitResult,
  ExamMyExamItem,
} from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  ExamAttemptProgressQueryDto,
  ReportAttemptEventsDto,
  SaveAnswersDto,
  StartExamAttemptDto,
  SubmitExamAttemptDto,
} from '../../modules/exam/dto/exam-attempt.dto';
import { ExamAttemptService } from '../../modules/exam/exam-attempt.service';

/**
 * 作答端接口（M3-05）。
 * - 答题端（`mine` / 开考 / 续答 / 保存 / 交卷 / 心跳）：登录即可，身份一律取 `principal.employeeId`；
 * - 管理端（`GET /exam-attempts?taskId=`）：需要 `exam:attempt:read`，数据范围沿用考试任务。
 * 路由顺序：静态段 `mine` 声明在 `:id` 之前。
 */
@ApiTags('exam-attempt')
@ApiBearerAuth()
@Controller('exam-attempts')
export class ExamAttemptController {
  constructor(private readonly service: ExamAttemptService) {}

  @Get('mine')
  @ApiOperation({ summary: '我的考试（待开始/进行中/已交卷/已超时/已结束，含剩余次数与剩余秒数）' })
  mine(@CurrentUser() auth: RequestAuth): Promise<ExamMyExamItem[]> {
    return this.service.mine(auth);
  }

  @Post()
  @Audit('exam', 'attempt:start')
  @ApiOperation({ summary: '开考（时间窗内、次数未用尽；已有进行中记录幂等返回该次现场）' })
  open(@Body() dto: StartExamAttemptDto, @CurrentUser() auth: RequestAuth): Promise<ExamAttemptSession> {
    return this.service.open(dto, auth);
  }

  @Get()
  @RequirePermissions(PERM.EXAM_ATTEMPT_READ)
  @ApiOperation({ summary: '管理端·作答进度（指标卡 + 分页；按人取最新一次作答）' })
  progress(
    @Query() query: ExamAttemptProgressQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamAttemptProgressResult> {
    return this.service.progress(query, auth);
  }

  @Get(':id')
  @ApiOperation({ summary: '续答（题目快照 + 已存答案 + 剩余秒数；超时惰性置 EXPIRED）' })
  session(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamAttemptSession> {
    return this.service.session(id, auth);
  }

  @Patch(':id/answers')
  @Audit('exam', 'attempt:save')
  @ApiOperation({ summary: '保存答案（1–20 条/次；answeredAt 旧的补传不覆盖新答案）' })
  save(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SaveAnswersDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamAnswerSaveResult> {
    return this.service.save(id, dto, auth);
  }

  @Post(':id/submit')
  @Audit('exam', 'attempt:submit')
  @ApiOperation({ summary: '交卷（先落库最后一批答案；已交卷幂等；超时仍受理一次以封存答案）' })
  submit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SubmitExamAttemptDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamAttemptSubmitResult> {
    return this.service.submit(id, dto, auth);
  }

  @Post(':id/heartbeat')
  @ApiOperation({ summary: '心跳（返回服务器时间与剩余秒数；断线 > 90s 累加 interruptedCount）' })
  heartbeat(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamAttemptHeartbeatResult> {
    return this.service.heartbeat(id, auth);
  }

  @Post(':id/events')
  @ApiOperation({
    summary: '切屏上报（M3-07：本人 + 进行中；1–20 条，服务端记时间；只记录不阻断）',
  })
  reportEvents(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReportAttemptEventsDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamAttemptEventReportResult> {
    return this.service.reportEvents(id, dto, auth);
  }

  @Get(':id/events')
  @RequirePermissions(PERM.EXAM_ATTEMPT_READ)
  @ApiOperation({ summary: '管理端·切屏记录（明细 + 汇总，阅卷台用；数据范围沿用任务）' })
  events(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ExamAttemptEventsResult> {
    return this.service.events(id, auth);
  }
}