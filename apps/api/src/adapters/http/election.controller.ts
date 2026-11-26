import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type {
  ElectionCandidatePage,
  ElectionDetail,
  ElectionListPage,
  ElectionScreeningSummary,
} from '@em/shared';
import type { RequestAuth } from '../../core/context/auth-context';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import { PERM } from '../../core/permissions';
import {
  CandidateExportQueryDto,
  CandidateQueryDto,
  ElectionCreateDto,
  ElectionListQueryDto,
  ElectionRulesDto,
  ElectionUpdateDto,
} from '../../modules/election/dto/election.dto';
import { ElectionService } from '../../modules/election/election.service';

/**
 * 班组长评选：资格门槛（M4-04）。
 * 批次维护写审计；筛查与导出写审计（`election` 模块，动作 `screen` / `candidate:export`）。
 * 候选池读接口按数据范围裁剪，不写审计（与 M4-01/M4-03 读接口一致）。
 */
@ApiTags('班组长评选')
@ApiBearerAuth()
@Controller('elections')
export class ElectionController {
  constructor(private readonly service: ElectionService) {}

  @Get()
  @RequirePermissions(PERM.ELECTION_PLAN_READ)
  @ApiOperation({ summary: '评选批次列表（年度 / 状态 / 关键字筛选，含候选人数与通过人数）' })
  list(@Query() query: ElectionListQueryDto): Promise<ElectionListPage> {
    return this.service.list(query);
  }

  @Get(':id')
  @RequirePermissions(PERM.ELECTION_PLAN_READ)
  @ApiOperation({ summary: '批次详情：基础信息 + 4 条资格门槛规则（未配置时返回默认值）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string): Promise<ElectionDetail> {
    return this.service.detail(id);
  }

  @Post()
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'create')
  @ApiOperation({ summary: '新建评选批次（编号 EL-YYYY-NNNN 由服务端生成，默认写入 4 条门槛规则）' })
  create(@Body() dto: ElectionCreateDto, @CurrentUser() auth: RequestAuth): Promise<ElectionDetail> {
    return this.service.create(dto, auth);
  }

  @Put(':id')
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'update')
  @ApiOperation({ summary: '修改批次基础信息（已关闭 / 已公示批次不可改）' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionUpdateDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionDetail> {
    return this.service.update(id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'delete')
  @ApiOperation({ summary: '删除批次（软删；已关闭 / 已公示批次不可删）' })
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ id: string }> {
    return this.service.remove(id, auth);
  }

  @Put(':id/rules')
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'rules:save')
  @ApiOperation({ summary: '保存 4 条资格门槛规则（整体覆盖；阈值越界返回 5005）' })
  saveRules(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionRulesDto,
  ): Promise<ElectionDetail> {
    return this.service.saveRules(id, dto);
  }

  @Post(':id/screen')
  @RequirePermissions(PERM.ELECTION_CANDIDATE_MANAGE)
  @Audit('election', 'screen')
  @ApiOperation({ summary: '执行资格筛查：四类门槛判定 + 落库候选人快照（整批覆盖）' })
  screen(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionScreeningSummary> {
    return this.service.screen(id, auth);
  }

  @Get(':id/candidates')
  @RequirePermissions(PERM.ELECTION_PLAN_READ)
  @ApiOperation({ summary: '候选池分页（含四类指标快照与淘汰原因，按数据范围裁剪）' })
  candidates(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: CandidateQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionCandidatePage> {
    return this.service.candidates(id, query, auth);
  }

  @Get(':id/summary')
  @RequirePermissions(PERM.ELECTION_PLAN_READ)
  @ApiOperation({ summary: '筛查统计：通过率 + 淘汰原因分布（未筛查时 screenedAt 为 null）' })
  summary(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionScreeningSummary> {
    return this.service.summary(id, auth);
  }

  @Get(':id/candidates/export')
  @RequirePermissions(PERM.ELECTION_CANDIDATE_EXPORT)
  @Audit('election', 'candidate:export')
  @ApiOperation({ summary: '导出候选池 CSV（UTF-8 BOM，受数据范围与 20000 行上限约束）' })
  async export(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: CandidateExportQueryDto,
    @CurrentUser() auth: RequestAuth,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.service.exportCsv(id, query, auth);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="election-candidates.csv"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }
}