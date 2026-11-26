import {
  Body,
  Controller,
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
  ElectionObjectionPage,
  ElectionObjectionRow,
  ElectionResult,
  ElectionScoringOverview,
  ElectionTermPage,
  ElectionVoteBoard,
  ElectionVoteBoardSummary,
  ElectionVoteSubmitResult,
} from '@em/shared';
import type { RequestAuth } from '../../core/context/auth-context';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import { PERM } from '../../core/permissions';
import { ElectionVoteService } from '../../modules/election/election-vote.service';
import {
  ElectionObjectionDto,
  ElectionObjectionHandleDto,
  ElectionPublishDto,
  ElectionScoringConfigDto,
  ElectionTerminateDto,
  ElectionTermQueryDto,
  ElectionVoteDto,
} from '../../modules/election/dto/election-vote.dto';

/**
 * 班组长评选 · 多维加权评分 / 评议投票 / 公示 / 任期（M4-05）。
 * 权限：500 查看 / 501 维护 / 503 投票 / 504 公示 / 506 投票页 / 507 结果 / 508 导出 / 509 异议处理。
 */
@ApiTags('班组长评选')
@ApiBearerAuth()
@Controller('elections')
export class ElectionVoteController {
  constructor(private readonly service: ElectionVoteService) {}

  @Get('vote-boards')
  @RequirePermissions(PERM.ELECTION_VOTE_READ)
  @ApiOperation({ summary: '可投票批次列表（投票页选择批次用）' })
  async voteBoards(@CurrentUser() auth: RequestAuth): Promise<ElectionVoteBoardSummary[]> {
    return this.service.voteBoards(auth);
  }

  @Get('terms')
  @RequirePermissions(PERM.ELECTION_RESULT_READ)
  @ApiOperation({ summary: '任期列表（状态 / 年份 / 员工筛选，分页）' })
  async terms(@Query() query: ElectionTermQueryDto, @CurrentUser() auth: RequestAuth): Promise<ElectionTermPage> {
    return this.service.terms(query, auth);
  }

  @Post('terms/:id/terminate')
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'term:terminate')
  @ApiOperation({ summary: '提前终止任期（须填原因，留痕）' })
  async terminateTerm(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionTerminateDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ id: string }> {
    await this.service.terminateTerm(id, dto, auth);
    return { id };
  }

  @Post('objections/:id/handle')
  @RequirePermissions(PERM.ELECTION_OBJECTION_HANDLE)
  @Audit('election', 'objection:handle')
  @ApiOperation({ summary: '处理公示异议（成立 / 不成立，留痕）' })
  async handleObjection(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionObjectionHandleDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ id: string }> {
    await this.service.handleObjection(id, dto, auth);
    return { id };
  }

  @Get(':id/scoring')
  @RequirePermissions(PERM.ELECTION_PLAN_READ)
  @ApiOperation({ summary: '评分与任期配置概览（含投票窗口、公示期、参与统计）' })
  async overview(@Param('id', new ParseUUIDPipe()) id: string): Promise<ElectionScoringOverview> {
    return this.service.overview(id);
  }

  @Put(':id/scoring')
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'scoring:update')
  @ApiOperation({ summary: '保存五维权重与名额/公示/任期配置（权重合计须 100）' })
  async saveConfig(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionScoringConfigDto,
  ): Promise<ElectionScoringOverview> {
    return this.service.saveConfig(id, dto);
  }

  @Post(':id/open')
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'vote:open')
  @ApiOperation({ summary: '开放投票（须已筛查且有候选，按配置设投票窗口）' })
  async open(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionScoringOverview> {
    return this.service.open(id, auth);
  }

  @Post(':id/close')
  @RequirePermissions(PERM.ELECTION_PLAN_MANAGE)
  @Audit('election', 'vote:close')
  @ApiOperation({ summary: '关闭投票并结算（生成评分快照、排名与当选名单）' })
  async close(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionResult> {
    return this.service.close(id, auth);
  }

  @Get(':id/vote-board')
  @RequirePermissions(PERM.ELECTION_VOTE_READ)
  @ApiOperation({ summary: '投票看板（候选人 + 我的投票 + 参与率；投票期不返回票数）' })
  async voteBoard(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionVoteBoard> {
    return this.service.voteBoard(id, auth);
  }

  @Post(':id/votes')
  @RequirePermissions(PERM.ELECTION_VOTE_CAST)
  @Audit('election', 'vote:cast')
  @ApiOperation({ summary: '提交 / 修改投票（一人对一名候选人一票，窗口内可改）' })
  async castVote(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionVoteDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionVoteSubmitResult> {
    return this.service.castVote(id, dto, auth);
  }

  @Get(':id/result')
  @RequirePermissions(PERM.ELECTION_RESULT_READ)
  @ApiOperation({ summary: '结果榜单（维度分、票数、最终分、排名、当选、任期）' })
  async result(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionResult> {
    return this.service.result(id, auth);
  }

  @Get(':id/result/export')
  @RequirePermissions(PERM.ELECTION_RESULT_EXPORT)
  @Audit('election', 'result:export')
  @ApiOperation({ summary: '导出结果 CSV（UTF-8 BOM，受数据范围约束）' })
  async exportResult(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.service.exportCsv(id, auth);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="election-result.csv"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }

  @Post(':id/publish')
  @RequirePermissions(PERM.ELECTION_RESULT_PUBLISH)
  @Audit('election', 'result:publish')
  @ApiOperation({ summary: '发布公示（CLOSED → PUBLISHED，生成当选人任期）' })
  async publish(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionPublishDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionResult> {
    return this.service.publish(id, dto, auth);
  }

  @Get(':id/objections')
  @RequirePermissions(PERM.ELECTION_RESULT_READ)
  @ApiOperation({ summary: '公示异议列表（按数据范围裁剪）' })
  async objections(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionObjectionPage> {
    return this.service.objections(id, auth);
  }

  @Post(':id/objections')
  @RequirePermissions(PERM.ELECTION_VOTE_READ)
  @Audit('election', 'objection:create')
  @ApiOperation({ summary: '公示期内提交异议（一人对一名当选人一条）' })
  async createObjection(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ElectionObjectionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<ElectionObjectionRow> {
    return this.service.createObjection(id, dto, auth);
  }
}