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
  ExamQuestionDetail,
  ExamQuestionListItem,
  ExamQuestionSummary,
  PageResult,
} from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  CreateExamQuestionDto,
  ExamQuestionDeleteQueryDto,
  ExamQuestionQueryDto,
  UpdateExamQuestionDto,
} from '../../modules/exam/dto/exam-question.dto';
import { ExamQuestionService } from '../../modules/exam/exam-question.service';

/**
 * 题库接口（M3-01）。
 * 权限：exam:question:read / create / update / delete；题库为全厂配置，不做数据范围裁剪。
 * 路由顺序：静态段 `stats` 声明在 `:id` 之前。
 */
@ApiTags('exam-question')
@ApiBearerAuth()
@Controller('exam-questions')
export class ExamQuestionController {
  constructor(private readonly service: ExamQuestionService) {}

  @Get()
  @RequirePermissions(PERM.EXAM_QUESTION_READ)
  @ApiOperation({ summary: '题库列表（分页，支持编号/题干关键字与题型筛选）' })
  list(@Query() query: ExamQuestionQueryDto): Promise<PageResult<ExamQuestionListItem>> {
    return this.service.list(query);
  }

  @Get('stats')
  @RequirePermissions(PERM.EXAM_QUESTION_READ)
  @ApiOperation({ summary: '题库统计（与列表同口径：总量、题型分布、实操题数、评分表体检）' })
  stats(@Query() query: ExamQuestionQueryDto): Promise<ExamQuestionSummary> {
    return this.service.summary(query);
  }

  @Get(':id')
  @RequirePermissions(PERM.EXAM_QUESTION_READ)
  @ApiOperation({ summary: '题目详情（含选项、评分表与版本号）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string): Promise<ExamQuestionDetail> {
    return this.service.detail(id);
  }

  @Post()
  @RequirePermissions(PERM.EXAM_QUESTION_CREATE)
  @Audit('exam', 'question:create')
  @ApiOperation({ summary: '新增题目（按题型校验选项/答案/评分表结构）' })
  create(
    @CurrentUser() auth: RequestAuth,
    @Body() dto: CreateExamQuestionDto,
  ): Promise<ExamQuestionDetail> {
    return this.service.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.EXAM_QUESTION_UPDATE)
  @Audit('exam', 'question:update')
  @ApiOperation({ summary: '编辑题目（整体覆盖式更新，带 version 乐观锁）' })
  update(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateExamQuestionDto,
  ): Promise<ExamQuestionDetail> {
    return this.service.update(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions(PERM.EXAM_QUESTION_DELETE)
  @Audit('exam', 'question:delete')
  @ApiOperation({ summary: '删除题目（软删，带 version 乐观锁）' })
  remove(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: ExamQuestionDeleteQueryDto,
  ): Promise<{ ok: true }> {
    return this.service.remove(auth, id, query.version);
  }
}