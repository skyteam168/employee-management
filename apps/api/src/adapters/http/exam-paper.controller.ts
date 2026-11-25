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
  ExamPaperDetail,
  ExamPaperListItem,
  ExamPaperPreviewResult,
  ExamPaperSummary,
  PageResult,
} from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  CreateExamPaperDto,
  ExamPaperDeleteQueryDto,
  ExamPaperQueryDto,
  ExamPaperVersionDto,
  PreviewExamPaperDto,
  UpdateExamPaperDto,
} from '../../modules/exam/dto/exam-paper.dto';
import { ExamPaperService } from '../../modules/exam/exam-paper.service';

/**
 * 组卷接口（M3-03）。
 * 权限：exam:paper:read 查看 / manage 组卷维护 / publish 发布与撤回；试卷为全厂配置，不做数据范围裁剪。
 * 路由顺序：静态段 `stats`、`next-code` 声明在 `:id` 之前。
 */
@ApiTags('exam-paper')
@ApiBearerAuth()
@Controller('exam-papers')
export class ExamPaperController {
  constructor(private readonly service: ExamPaperService) {}

  @Get()
  @RequirePermissions(PERM.EXAM_PAPER_READ)
  @ApiOperation({ summary: '试卷列表（分页，支持编号/名称关键字与方式、状态筛选）' })
  list(@Query() query: ExamPaperQueryDto): Promise<PageResult<ExamPaperListItem>> {
    return this.service.list(query);
  }

  @Get('stats')
  @RequirePermissions(PERM.EXAM_PAPER_READ)
  @ApiOperation({ summary: '试卷统计（与列表同口径：总量、草稿/已发布、手动/随机、平均总分与及格率）' })
  stats(@Query() query: ExamPaperQueryDto): Promise<ExamPaperSummary> {
    return this.service.summary(query);
  }

  @Get('next-code')
  @RequirePermissions(PERM.EXAM_PAPER_MANAGE)
  @ApiOperation({ summary: '下一个试卷编号（P-年份-四位序号）' })
  nextCode(): Promise<string> {
    return this.service.nextCode();
  }

  @Get(':id')
  @RequirePermissions(PERM.EXAM_PAPER_READ)
  @ApiOperation({ summary: '试卷详情（卷内题目、每题分值与随机规则）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string): Promise<ExamPaperDetail> {
    return this.service.detail(id);
  }

  @Post('preview')
  @RequirePermissions(PERM.EXAM_PAPER_MANAGE)
  @ApiOperation({ summary: '随机规则试算（不落库，返回每条规则圈定数与抽样预览）' })
  preview(@Body() dto: PreviewExamPaperDto): Promise<ExamPaperPreviewResult> {
    return this.service.preview(dto.rules);
  }

  @Post()
  @RequirePermissions(PERM.EXAM_PAPER_MANAGE)
  @Audit('exam', 'paper:create')
  @ApiOperation({ summary: '新增试卷（手动选题或随机规则抽题，总分与及格线服务端校验）' })
  create(@CurrentUser() auth: RequestAuth, @Body() dto: CreateExamPaperDto): Promise<ExamPaperDetail> {
    return this.service.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.EXAM_PAPER_MANAGE)
  @Audit('exam', 'paper:update')
  @ApiOperation({ summary: '编辑试卷（整体覆盖，仅草稿，带 version 乐观锁）' })
  update(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateExamPaperDto,
  ): Promise<ExamPaperDetail> {
    return this.service.update(auth, id, dto);
  }

  @Post(':id/publish')
  @RequirePermissions(PERM.EXAM_PAPER_PUBLISH)
  @Audit('exam', 'paper:publish')
  @ApiOperation({ summary: '发布试卷（草稿 → 已发布，发布后冻结，需先撤回）' })
  publish(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ExamPaperVersionDto,
  ): Promise<ExamPaperDetail> {
    return this.service.publish(auth, id, dto.version);
  }

  @Post(':id/withdraw')
  @RequirePermissions(PERM.EXAM_PAPER_PUBLISH)
  @Audit('exam', 'paper:withdraw')
  @ApiOperation({ summary: '撤回试卷（已发布 → 草稿）' })
  withdraw(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ExamPaperVersionDto,
  ): Promise<ExamPaperDetail> {
    return this.service.withdraw(auth, id, dto.version);
  }

  @Delete(':id')
  @RequirePermissions(PERM.EXAM_PAPER_MANAGE)
  @Audit('exam', 'paper:delete')
  @ApiOperation({ summary: '删除试卷（软删，仅草稿，带 version 乐观锁）' })
  remove(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: ExamPaperDeleteQueryDto,
  ): Promise<{ ok: true }> {
    return this.service.remove(auth, id, query.version);
  }
}