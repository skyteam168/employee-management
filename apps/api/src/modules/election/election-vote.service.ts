import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Election } from '@prisma/client';
import {
  ELECTION_SCORING_DEFAULT_CONFIG,
  ERRORS,
  type ElectionDimensionScores,
  type ElectionObjectionPage,
  type ElectionObjectionRow,
  type ElectionResult,
  type ElectionScoreRow,
  type ElectionScoringConfig,
  type ElectionScoringOverview,
  type ElectionTermPage,
  type ElectionTermRow,
  type ElectionTermStatus,
  type ElectionVoteBoard,
  type ElectionVoteBoardSummary,
  type ElectionVoteBoardCandidate,
  type ElectionVoteChoice,
  type ElectionVoteSubmitResult,
} from '@em/shared';
import type { RequestAuth } from '../../core/context/auth-context';
import { BizException } from '../../common/exceptions/biz.exception';
import { ElectionVoteRepository, type CandidateSnapshot } from './election-vote.repository';
import type {
  ElectionObjectionDto,
  ElectionObjectionHandleDto,
  ElectionPublishDto,
  ElectionScoringConfigDto,
  ElectionTerminateDto,
  ElectionTermQueryDto,
  ElectionVoteDto,
} from './dto/election-vote.dto';
import {
  computeDimensionScores,
  computeFinalScore,
  computeObjectiveScore,
  electRows,
  rankRows,
  termWindow,
  validateScoringConfig,
  type ScoringMetrics,
  type VoteTally,
} from './election-scoring.util';

/** 组织名称取值：中文 → 越南语 → 英文（无多语数据的班组名同样适用） */
function pickName(zh: string | null, vi: string | null, en: string | null): string {
  return zh ?? vi ?? en ?? '';
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * 班组长评选 · 多维加权评分 + 评议投票 + 公示 + 任期（M4-05）。
 * 口径见 docs/M4-05多维加权评分与评议投票设计方案.md §2。
 */
@Injectable()
export class ElectionVoteService {
  private readonly logger = new Logger(ElectionVoteService.name);

  constructor(private readonly repo: ElectionVoteRepository) {}

  // ---------------------------------------------------------------- 概览与配置

  /** 评分概览：配置 + 窗口 + 统计（`GET /elections/:id/scoring`） */
  async overview(id: string): Promise<ElectionScoringOverview> {
    const election = await this.requireElection(id);
    const config = this.configOf(election);
    const [eligibleCount, voterCount, votedCount, voteCount, pendingObjections] = await Promise.all([
      this.repo.findEligibleCandidates(election.id, null, null).then((rows) => rows.length),
      this.voterCountOf(election),
      this.repo.countVotedEmployees(election.id),
      this.repo.countVotes(election.id),
      this.repo.countPendingObjections(election.id),
    ]);
    return {
      electionId: election.id,
      status: election.status,
      config,
      voteStartAt: election.voteStartAt?.toISOString() ?? null,
      voteEndAt: election.voteEndAt?.toISOString() ?? null,
      publishStartAt: election.publishStartAt?.toISOString() ?? null,
      publishEndAt: election.publishEndAt?.toISOString() ?? null,
      screenedAt: election.screenedAt?.toISOString() ?? null,
      scoredAt: election.scoredAt?.toISOString() ?? null,
      eligibleCount,
      voterCount,
      votedCount,
      voteCount,
      pendingObjections,
    };
  }

  /** 保存评分与任期配置（仅 DRAFT / SCREENING） */
  async saveConfig(id: string, dto: ElectionScoringConfigDto): Promise<ElectionScoringOverview> {
    const election = await this.requireElection(id);
    if (election.status !== 'DRAFT' && election.status !== 'SCREENING') {
      throw new BizException(ERRORS.ELECT_STATUS_INVALID, `status=${election.status}`);
    }
    const config: ElectionScoringConfig = {
      weights: { ...dto.weights },
      targetSeniorityMonths: dto.targetSeniorityMonths,
      quotaMode: dto.quotaMode,
      quotaPerTeam: dto.quotaPerTeam,
      quotaOverall: dto.quotaOverall,
      voteDays: dto.voteDays,
      publishDays: dto.publishDays,
      termMonths: dto.termMonths,
      maxTerms: dto.maxTerms,
    };
    const invalid = validateScoringConfig(config);
    if (invalid) throw new BizException(ERRORS.ELECT_SCORING_CONFIG_INVALID, invalid);
    await this.repo.updateElection(id, { scoringConfig: config as unknown as Prisma.InputJsonValue });
    return this.overview(id);
  }

  // ---------------------------------------------------------------- 状态机

  /** 开放投票：要求已筛查且有候选（SCREENING → OPEN） */
  async open(id: string, auth: RequestAuth): Promise<ElectionScoringOverview> {
    const election = await this.requireElection(id);
    if (election.status !== 'DRAFT' && election.status !== 'SCREENING') {
      throw new BizException(ERRORS.ELECT_STATUS_INVALID, `status=${election.status}`);
    }
    if (!election.screenedAt) throw new BizException(ERRORS.ELECT_NOT_SCREENED, `electionId=${id}`);
    const eligibleCount = (await this.repo.findEligibleCandidates(id, null, null)).length;
    if (eligibleCount === 0) throw new BizException(ERRORS.ELECT_NOT_ELIGIBLE, '候选池为空');
    const config = this.configOf(election);
    const now = new Date();
    const voteEndAt = new Date(now.getTime() + config.voteDays * 86_400_000);
    await this.repo.updateElection(id, {
      status: 'OPEN',
      voteStartAt: now,
      voteEndAt,
      scoredAt: null,
      scoredBy: auth.userId,
    });
    return this.overview(id);
  }

  /** 关闭投票并结算（OPEN → CLOSED） */
  async close(id: string, auth: RequestAuth): Promise<ElectionResult> {
    const election = await this.requireElection(id);
    if (election.status !== 'OPEN') {
      throw new BizException(ERRORS.ELECT_STATUS_INVALID, `status=${election.status}`);
    }
    await this.settle(election, auth);
    return this.result(id, auth);
  }

  /** 结算：算分 → 排名 → 当选 → 落快照（幂等，可重复调用） */
  private async settle(election: Election, auth: RequestAuth): Promise<void> {
    const config = this.configOf(election);
    const candidates = await this.repo.findEligibleCandidates(election.id, null, null);
    if (candidates.length === 0) throw new BizException(ERRORS.ELECT_NOT_ELIGIBLE, '候选池为空');

    const votes = await this.repo.findVotes(election.id);
    const tally = new Map<string, VoteTally>();
    for (const vote of votes) {
      const current = tally.get(vote.candidateEmployeeId) ?? { approve: 0, reject: 0, abstain: 0 };
      if (vote.choice === 'APPROVE') current.approve += 1;
      else if (vote.choice === 'REJECT') current.reject += 1;
      else current.abstain += 1;
      tally.set(vote.candidateEmployeeId, current);
    }

    const skill = await this.skillProgress(candidates);
    const scored = candidates.map((candidate) => {
      const metrics: ScoringMetrics = {
        seniorityMonths: candidate.metrics.seniorityMonths ?? null,
        appraisalScoreRate: candidate.metrics.appraisalScoreRate ?? null,
        examScoreRate: candidate.metrics.examScoreRate ?? null,
        skillMet: skill.get(candidate.employeeId)?.met ?? 0,
        skillRequired: skill.get(candidate.employeeId)?.required ?? 0,
      };
      const votesOf = tally.get(candidate.employeeId) ?? { approve: 0, reject: 0, abstain: 0 };
      const dimensionScores = computeDimensionScores(metrics, votesOf, config);
      const objectiveScore = computeObjectiveScore(dimensionScores, config.weights);
      const finalScore = computeFinalScore(dimensionScores, config.weights);
      const valid = votesOf.approve + votesOf.reject;
      return {
        candidate,
        metrics,
        votesOf,
        dimensionScores,
        objectiveScore,
        finalScore,
        voteApproveRate: valid > 0 ? Math.round((votesOf.approve / valid) * 10000) / 100 : null,
        employeeId: candidate.employeeId,
        employeeNo: candidate.employeeNo,
        teamKey: candidate.teamId ?? candidate.deptId,
        seniorityMonths: candidate.metrics.seniorityMonths ?? null,
      };
    });

    const ranked = rankRows(scored);
    const history = await this.termHistoryMap(ranked.map((row) => row.employeeId), election.id);
    const { elected, skipped } = electRows(ranked, config, history);

    await this.repo.replaceScores(
      election.id,
      ranked.map((row) => ({
        employeeId: row.employeeId,
        teamId: row.candidate.teamId,
        metrics: {
          seniorityMonths: row.metrics.seniorityMonths,
          appraisalScoreRate: row.metrics.appraisalScoreRate,
          examScoreRate: row.metrics.examScoreRate,
          skillMet: row.metrics.skillMet,
          skillRequired: row.metrics.skillRequired,
        },
        dimensionScores: row.dimensionScores as unknown as Prisma.InputJsonValue,
        objectiveScore: row.objectiveScore,
        voteApprove: row.votesOf.approve,
        voteReject: row.votesOf.reject,
        voteAbstain: row.votesOf.abstain,
        voteApproveRate: row.voteApproveRate,
        finalScore: row.finalScore,
        rank: row.rank,
        elected: elected.has(row.employeeId),
        termLimitSkipped: skipped.has(row.employeeId),
      })),
    );
    // 重新结算后旧任期作废，待重新公示
    await this.repo.replaceTerms(election.id, []);
    await this.repo.updateElection(election.id, {
      status: 'CLOSED',
      scoredAt: new Date(),
      scoredBy: auth.userId,
      publishStartAt: null,
      publishEndAt: null,
      publishedAt: null,
      publishedBy: null,
    });
    this.logger.log(
      `election ${election.code} settled: candidates=${ranked.length} elected=${elected.size} skipped=${skipped.size}`,
    );
  }

  // ---------------------------------------------------------------- 投票

  /** 可投票批次列表（506）：投票页用于选择批次，员工无需批次查看权限 */
  async voteBoards(auth: RequestAuth): Promise<ElectionVoteBoardSummary[]> {
    const rows = await this.repo.findVotableElections();
    const deptIds = new Set(auth.scope.deptIds);
    const visible = rows.filter(
      (row) => auth.scope.all || row.scopeDeptId === null || deptIds.has(row.scopeDeptId),
    );
    const now = Date.now();
    const list: ElectionVoteBoardSummary[] = [];
    for (const row of visible) {
      const candidateCount = await this.repo.countEligibleCandidates(row.id);
      const mine = auth.employeeId ? await this.repo.findVotesByVoter(row.id, auth.employeeId) : [];
      list.push({
        electionId: row.id,
        code: row.code,
        name: pickName(row.nameZh, row.nameVi, row.nameEn),
        status: row.status,
        voteStartAt: row.voteStartAt?.toISOString() ?? null,
        voteEndAt: row.voteEndAt?.toISOString() ?? null,
        votingOpen:
          row.status === 'OPEN' &&
          row.voteStartAt !== null &&
          row.voteEndAt !== null &&
          now >= row.voteStartAt.getTime() &&
          now <= row.voteEndAt.getTime(),
        myVotedCount: mine.length,
        candidateCount,
      });
    }
    return list;
  }

  /** 投票看板：候选人 + 我的投票 + 参与率（投票期不返回票数）
   *  选票与数据范围无关：批次内通过筛查的候选人全员可见，否则 SELF 范围员工看不到候选人。 */
  async voteBoard(id: string, auth: RequestAuth): Promise<ElectionVoteBoard> {
    const election = await this.requireElection(id);
    const candidates = await this.repo.findEligibleCandidates(id, null, null);
    const mine = auth.employeeId ? await this.repo.findVotesByVoter(id, auth.employeeId) : [];
    const choiceOf = new Map(mine.map((vote) => [vote.candidateEmployeeId, vote.choice]));
    const voterCount = await this.voterCountOf(election);
    const votedCount = await this.repo.countVotedEmployees(id);
    const now = Date.now();
    const votingOpen =
      election.status === 'OPEN' &&
      election.voteStartAt !== null &&
      election.voteEndAt !== null &&
      now >= election.voteStartAt.getTime() &&
      now <= election.voteEndAt.getTime();

    const list: ElectionVoteBoardCandidate[] = candidates.map((candidate) => ({
      employeeId: candidate.employeeId,
      employeeNo: candidate.employeeNo,
      name: candidate.displayName,
      deptName: pickName(candidate.deptNameZh, candidate.deptNameVi, candidate.deptNameEn),
      teamName: pickName(candidate.teamNameZh, candidate.teamNameVi, candidate.teamNameEn),
      // 班组三语名称：班组为空时回退部门名（本系统员工部门即所属班组），供前端按当前语言取值
      teamNameZh: candidate.teamNameZh ?? candidate.deptNameZh ?? '',
      teamNameVi: candidate.teamNameVi ?? candidate.deptNameVi ?? '',
      teamNameEn: candidate.teamNameEn ?? candidate.deptNameEn ?? '',
      positionName: pickName(candidate.positionNameZh, candidate.positionNameVi, candidate.positionNameEn),
      seniorityMonths: candidate.metrics.seniorityMonths ?? null,
      appraisalScoreRate: candidate.metrics.appraisalScoreRate ?? null,
      examScoreRate: candidate.metrics.examScoreRate ?? null,
      skillMet: candidate.metrics.skillLevel ?? null,
      skillRequired: candidate.metrics.requiredSkillLevel ?? null,
      myChoice: choiceOf.get(candidate.employeeId) ?? null,
      canVote: votingOpen && candidate.employeeId !== auth.employeeId,
    }));

    return {
      electionId: election.id,
      code: election.code,
      name: pickName(election.nameZh, election.nameVi, election.nameEn),
      status: election.status,
      voteStartAt: election.voteStartAt?.toISOString() ?? null,
      voteEndAt: election.voteEndAt?.toISOString() ?? null,
      votingOpen,
      candidates: list,
      myVotedCount: mine.length,
      candidateCount: candidates.length,
      participationRate: voterCount > 0 ? Math.round((votedCount / voterCount) * 10000) / 100 : 0,
    };
  }

  /** 提交 / 修改投票（窗口内可改，一人对一名候选人一票） */
  async castVote(id: string, dto: ElectionVoteDto, auth: RequestAuth): Promise<ElectionVoteSubmitResult> {
    const election = await this.requireElection(id);
    const now = new Date();
    const inWindow =
      election.status === 'OPEN' &&
      election.voteStartAt !== null &&
      election.voteEndAt !== null &&
      now >= election.voteStartAt &&
      now <= election.voteEndAt;
    if (!inWindow) throw new BizException(ERRORS.ELECT_VOTE_WINDOW_CLOSED, `status=${election.status}`);
    if (!auth.employeeId) throw new BizException(ERRORS.AUTH_FORBIDDEN, '账号未绑定员工档案');
    if (dto.candidateEmployeeId === auth.employeeId) throw new BizException(ERRORS.ELECT_VOTE_SELF);

    const candidates = await this.repo.findEligibleCandidates(id, null, null);
    if (!candidates.some((candidate) => candidate.employeeId === dto.candidateEmployeeId)) {
      throw new BizException(ERRORS.ELECT_VOTE_CANDIDATE_INVALID, `candidate=${dto.candidateEmployeeId}`);
    }
    const scopePath = await this.repo.findScopePath(election.scopeDeptId);
    if (scopePath === undefined) throw new BizException(ERRORS.AUTH_FORBIDDEN, '评选范围部门不存在');
    const voters = await this.repo.findVoterEmployeeIds(id, scopePath);
    if (!voters.includes(auth.employeeId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, '不在本次评选范围内');
    }

    const saved = await this.repo.upsertVote({
      electionId: id,
      voterEmployeeId: auth.employeeId,
      candidateEmployeeId: dto.candidateEmployeeId,
      choice: dto.choice,
      comment: dto.comment?.trim() || null,
    });
    const mine = await this.repo.findVotesByVoter(id, auth.employeeId);
    return {
      candidateEmployeeId: saved.candidateEmployeeId,
      choice: saved.choice as ElectionVoteChoice,
      updatedAt: saved.updatedAt.toISOString(),
      myVotedCount: mine.length,
      candidateCount: candidates.length,
    };
  }

  // ---------------------------------------------------------------- 结果与公示

  /** 结果榜单（结算后可见，含维度分明细与任期） */
  async result(id: string, auth: RequestAuth): Promise<ElectionResult> {
    const election = await this.requireElection(id);
    const { rows, teamNames } = await this.repo.findScores(id);
    const { rows: termRows, teamNames: termTeams } = await this.repo.findTermsByElection(id);
    const objections = await this.repo.findObjections(id);
    const scopedRows = this.filterByScope(rows, auth);
    const scopedTerms = this.filterByScope(termRows, auth);
    const [voterCount, votedCount, voteCount] = await Promise.all([
      this.voterCountOf(election),
      this.repo.countVotedEmployees(id),
      this.repo.countVotes(id),
    ]);
    const now = Date.now();
    const publishing =
      election.status === 'PUBLISHED' &&
      election.publishStartAt !== null &&
      election.publishEndAt !== null &&
      now <= election.publishEndAt.getTime();

    return {
      electionId: election.id,
      code: election.code,
      name: pickName(election.nameZh, election.nameVi, election.nameEn),
      status: election.status,
      config: this.configOf(election),
      scoredAt: election.scoredAt?.toISOString() ?? null,
      publishStartAt: election.publishStartAt?.toISOString() ?? null,
      publishEndAt: election.publishEndAt?.toISOString() ?? null,
      voterCount,
      votedCount,
      voteCount,
      rows: scopedRows.map((row) => this.toScoreRow(row, teamNames)),
      terms: scopedTerms.map((term) => this.toTermRow(term, termTeams)),
      objections: objections
        .filter((objection) => auth.scope.all || auth.scope.deptIds.includes(objection.employee.deptId))
        .map((objection) => this.toObjectionRow(objection)),
      publishing,
    };
  }

  /** 结果 CSV（UTF-8 BOM） */
  async exportCsv(id: string, auth: RequestAuth): Promise<{ buffer: Buffer; filename: string; rowCount: number }> {
    const election = await this.requireElection(id);
    if (!election.scoredAt) throw new BizException(ERRORS.ELECT_RESULT_NOT_CLOSED, `electionId=${id}`);
    const { rows, teamNames } = await this.repo.findScores(id);
    const scoped = this.filterByScope(rows, auth);
    const header = [
      '排名', '工号', '姓名', '班组', '考核分', '考试分', '技能分', '工龄分',
      '客观分', '赞成', '反对', '弃权', '赞成率(%)', '评议分', '最终分', '当选', '连任跳过',
    ];
    const lines = [header.map(csvCell).join(',')];
    for (const row of scoped.map((item) => this.toScoreRow(item, teamNames))) {
      lines.push(
        [
          row.rank, row.employeeNo, row.name, row.teamName,
          row.dimensionScores.appraisal, row.dimensionScores.exam, row.dimensionScores.skill,
          row.dimensionScores.seniority, row.objectiveScore,
          row.voteApprove, row.voteReject, row.voteAbstain, row.voteApproveRate ?? '',
          row.dimensionScores.vote, row.finalScore,
          row.elected ? '是' : '否', row.termLimitSkipped ? '是' : '否',
        ]
          .map(csvCell)
          .join(','),
      );
    }
    return {
      buffer: Buffer.from(`\ufeff${lines.join('\r\n')}`, 'utf8'),
      filename: `${election.code}-result.csv`,
      rowCount: scoped.length,
    };
  }

  /** 发布公示：生成任期（CLOSED → PUBLISHED） */
  async publish(id: string, dto: ElectionPublishDto, auth: RequestAuth): Promise<ElectionResult> {
    const election = await this.requireElection(id);
    if (election.status !== 'CLOSED' || !election.scoredAt) {
      throw new BizException(ERRORS.ELECT_RESULT_NOT_CLOSED, `status=${election.status}`);
    }
    const pending = await this.repo.countPendingObjections(id);
    if (pending > 0) throw new BizException(ERRORS.ELECT_RESULT_NOT_CLOSED, `pendingObjections=${pending}`);

    const config = this.configOf(election);
    const publishDays = dto.publishDays ?? config.publishDays;
    const now = new Date();
    const publishEndAt = new Date(now.getTime() + publishDays * 86_400_000);
    const { startDate, endDate } = termWindow(publishEndAt, config.termMonths);

    const { rows } = await this.repo.findScores(id);
    const elected = rows.filter((row) => row.elected);
    const history = await this.repo.findTermHistory(elected.map((row) => row.employeeId));
    const termNoMap = new Map<string, number>();
    for (const term of history) {
      if (term.electionId === id) continue;
      const key = `${term.employeeId}:${term.teamId ?? ''}`;
      termNoMap.set(key, (termNoMap.get(key) ?? 0) + 1);
    }

    const termRows = elected.map((row) => ({
      electionId: id,
      employeeId: row.employeeId,
      teamId: row.teamId,
      termNo: (termNoMap.get(`${row.employeeId}:${row.teamId ?? ''}`) ?? 0) + 1,
      startDate,
      endDate,
      createdBy: auth.userId,
    }));

    // 公告载荷只含 ID 与摘要（rule.md §10.4）：名单上限 50 条，超出用 electedTotal 表达总数
    await this.repo.publishWithTerms(
      id,
      {
        status: 'PUBLISHED',
        publishStartAt: now,
        publishEndAt,
        publishedAt: now,
        publishedBy: auth.userId,
      },
      termRows,
      {
        electionId: id,
        code: election.code,
        name: election.nameZh,
        publishedAt: now.toISOString(),
        termCount: termRows.length,
        electedTotal: termRows.length,
        elected: elected.slice(0, 50).map((row) => ({
          employeeId: row.employeeId,
          employeeNo: row.employee.employeeNo,
          employeeName: row.employee.displayName,
          deptId: row.employee.deptId,
          teamId: row.teamId,
          termNo: (termNoMap.get(`${row.employeeId}:${row.teamId ?? ''}`) ?? 0) + 1,
        })),
      },
      now,
    );
    return this.result(id, auth);
  }

  // ---------------------------------------------------------------- 任期

  /** 任期列表（分页，状态按 endDate 计算 EXPIRED） */
  async terms(query: ElectionTermQueryDto, auth: RequestAuth): Promise<ElectionTermPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const { total, rows, teamNames } = await this.repo.findTermsPage({
      page,
      pageSize,
      status: query.status,
      year: query.year,
      employeeId: query.employeeId,
      visibleDeptIds: auth.scope.all ? null : auth.scope.deptIds,
      selfEmployeeId: auth.scope.all ? null : auth.scope.selfEmployeeId,
    });
    return { total, page, pageSize, rows: rows.map((row) => this.toTermRow(row, teamNames)) };
  }

  /** 提前终止任期 */
  async terminateTerm(termId: string, dto: ElectionTerminateDto, auth: RequestAuth): Promise<void> {
    const term = await this.repo.findTermById(termId);
    if (!term) throw new BizException(ERRORS.ELECT_NOT_FOUND, `termId=${termId}`);
    if (term.status === 'TERMINATED') throw new BizException(ERRORS.ELECT_TERM_LIMIT, `termId=${termId}`);
    await this.repo.terminateTerm(termId, { userId: auth.userId, reason: dto.reason });
  }

  // ---------------------------------------------------------------- 公示异议

  async objections(id: string, auth: RequestAuth): Promise<ElectionObjectionPage> {
    await this.requireElection(id);
    const rows = await this.repo.findObjections(id);
    const visible = rows.filter(
      (row) => auth.scope.all || auth.scope.deptIds.includes(row.employee.deptId),
    );
    return { total: visible.length, page: 1, pageSize: visible.length, rows: visible.map((row) => this.toObjectionRow(row)) };
  }

  /** 公示期内提交异议（一人对一名当选人一条） */
  async createObjection(id: string, dto: ElectionObjectionDto, auth: RequestAuth): Promise<ElectionObjectionRow> {
    const election = await this.requireElection(id);
    if (!auth.employeeId) throw new BizException(ERRORS.AUTH_FORBIDDEN, '账号未绑定员工档案');
    const now = Date.now();
    const inPublish =
      election.status === 'PUBLISHED' &&
      election.publishStartAt !== null &&
      election.publishEndAt !== null &&
      now >= election.publishStartAt.getTime() &&
      now <= election.publishEndAt.getTime();
    if (!inPublish) throw new BizException(ERRORS.ELECT_RESULT_NOT_CLOSED, `status=${election.status}`);

    const { rows } = await this.repo.findScores(id);
    const target = rows.find((row) => row.employeeId === dto.candidateEmployeeId && row.elected);
    if (!target) throw new BizException(ERRORS.ELECT_VOTE_CANDIDATE_INVALID, '被异议人不是当选人');

    const exists = await this.repo.findObjectionByPair(id, auth.employeeId, dto.candidateEmployeeId);
    if (exists) throw new BizException(ERRORS.ELECT_OBJECTION_INVALID, '已提交过同一候选人的异议');

    await this.repo.createObjection({
      electionId: id,
      employeeId: auth.employeeId,
      candidateEmployeeId: dto.candidateEmployeeId,
      reason: dto.reason.trim(),
    });
    const all = await this.repo.findObjections(id);
    return this.toObjectionRow(all[0]);
  }

  /** 处理异议（HR） */
  async handleObjection(
    objectionId: string,
    dto: ElectionObjectionHandleDto,
    auth: RequestAuth,
  ): Promise<void> {
    const objection = await this.repo.findObjectionById(objectionId);
    if (!objection) throw new BizException(ERRORS.ELECT_NOT_FOUND, `objectionId=${objectionId}`);
    if (objection.status !== 'PENDING') {
      throw new BizException(ERRORS.ELECT_OBJECTION_INVALID, '异议已处理');
    }
    await this.repo.handleObjection(objectionId, {
      status: dto.status,
      handledBy: auth.userId,
      handleNote: dto.note.trim(),
    });
  }

  // ---------------------------------------------------------------- 内部工具

  private async requireElection(id: string): Promise<Election> {
    const election = await this.repo.findElection(id);
    if (!election) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${id}`);
    return election;
  }

  private configOf(election: Election): ElectionScoringConfig {
    const raw = election.scoringConfig as Partial<ElectionScoringConfig> | null;
    if (!raw || typeof raw !== 'object') {
      return { ...ELECTION_SCORING_DEFAULT_CONFIG, weights: { ...ELECTION_SCORING_DEFAULT_CONFIG.weights } };
    }
    return {
      ...ELECTION_SCORING_DEFAULT_CONFIG,
      ...raw,
      weights: { ...ELECTION_SCORING_DEFAULT_CONFIG.weights, ...(raw.weights ?? {}) },
    };
  }

  private async voterCountOf(election: Election): Promise<number> {
    const scopePath = await this.repo.findScopePath(election.scopeDeptId);
    if (scopePath === undefined) return 0;
    const ids = await this.repo.findVoterEmployeeIds(election.id, scopePath);
    return ids.length;
  }

  /** 技能达标项 / 要求项（结算时按岗位要求重算） */
  private async skillProgress(
    candidates: CandidateSnapshot[],
  ): Promise<Map<string, { met: number; required: number }>> {
    const positionIds = Array.from(
      new Set(candidates.map((candidate) => candidate.positionId).filter((id): id is string => Boolean(id))),
    );
    const { held, required } = await this.repo.findSkillMatrix(
      candidates.map((candidate) => candidate.employeeId),
      positionIds,
    );
    const heldMap = new Map<string, number>();
    for (const item of held) heldMap.set(`${item.employeeId}:${item.skillId}`, item.level);
    const reqMap = new Map<string, Array<{ skillId: string; requiredLevel: number }>>();
    for (const item of required) {
      const list = reqMap.get(item.positionId) ?? [];
      list.push({ skillId: item.skillId, requiredLevel: item.requiredLevel });
      reqMap.set(item.positionId, list);
    }
    const result = new Map<string, { met: number; required: number }>();
    for (const candidate of candidates) {
      const requirements = candidate.positionId ? reqMap.get(candidate.positionId) ?? [] : [];
      let met = 0;
      for (const requirement of requirements) {
        const level = heldMap.get(`${candidate.employeeId}:${requirement.skillId}`) ?? 0;
        if (level >= requirement.requiredLevel) met += 1;
      }
      result.set(candidate.employeeId, { met, required: requirements.length });
    }
    return result;
  }

  /** 连任计数：`employeeId:teamKey` → 未终止的历史任期数（排除本批次） */
  private async termHistoryMap(employeeIds: string[], electionId: string): Promise<Map<string, number>> {
    const rows = await this.repo.findTermHistory(employeeIds);
    const map = new Map<string, number>();
    for (const row of rows) {
      if (row.electionId === electionId) continue;
      if (row.status === 'TERMINATED') continue;
      const key = `${row.employeeId}:${row.teamId ?? ''}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }

  private filterByScope<
    T extends {
      employeeId: string;
      employee: { deptId: string };
    },
  >(rows: T[], auth: RequestAuth): T[] {
    if (auth.scope.all) return rows;
    const deptIds = new Set(auth.scope.deptIds);
    return rows.filter(
      (row) => deptIds.has(row.employee.deptId) || row.employeeId === auth.scope.selfEmployeeId,
    );
  }

  private toScoreRow(
    row: {
      employeeId: string;
      teamId: string | null;
      rank: number;
      dimensionScores: Prisma.JsonValue;
      objectiveScore: Prisma.Decimal;
      voteApprove: number;
      voteReject: number;
      voteAbstain: number;
      voteApproveRate: Prisma.Decimal | null;
      finalScore: Prisma.Decimal;
      elected: boolean;
      termLimitSkipped: boolean;
      metrics: Prisma.JsonValue;
      employee: {
        employeeNo: string;
        displayName: string;
        deptId: string;
        dept: { nameZh: string | null; nameVi: string | null; nameEn: string | null } | null;
        position: { nameZh: string | null; nameVi: string | null; nameEn: string | null } | null;
      };
    },
    teamNames: Map<string, { nameZh: string; nameVi: string; nameEn: string | null }>,
  ): ElectionScoreRow {
    const metrics = (row.metrics ?? {}) as { seniorityMonths?: number | null };
    const team = row.teamId ? teamNames.get(row.teamId) : undefined;
    return {
      employeeId: row.employeeId,
      employeeNo: row.employee.employeeNo,
      name: row.employee.displayName,
      deptName: pickName(row.employee.dept?.nameZh ?? null, row.employee.dept?.nameVi ?? null, row.employee.dept?.nameEn ?? null),
      teamName: team ? pickName(team.nameZh, team.nameVi, team.nameEn) : '',
      positionName: pickName(
        row.employee.position?.nameZh ?? null,
        row.employee.position?.nameVi ?? null,
        row.employee.position?.nameEn ?? null,
      ),
      seniorityMonths: metrics.seniorityMonths ?? null,
      dimensionScores: row.dimensionScores as unknown as ElectionDimensionScores,
      objectiveScore: Number(row.objectiveScore),
      voteApprove: row.voteApprove,
      voteReject: row.voteReject,
      voteAbstain: row.voteAbstain,
      voteApproveRate: row.voteApproveRate === null ? null : Number(row.voteApproveRate),
      finalScore: Number(row.finalScore),
      rank: row.rank,
      elected: row.elected,
      termLimitSkipped: row.termLimitSkipped,
    };
  }

  private toTermRow(
    term: {
      id: string;
      electionId: string;
      employeeId: string;
      teamId: string | null;
      termNo: number;
      startDate: Date;
      endDate: Date;
      status: string;
      terminateReason: string | null;
      election: { code: string; nameZh: string | null; nameVi: string | null; nameEn: string | null };
      employee: {
        employeeNo: string;
        displayName: string;
        deptId: string;
        dept: { nameZh: string | null; nameVi: string | null; nameEn: string | null } | null;
      };
    },
    teamNames: Map<string, { nameZh: string; nameVi: string; nameEn: string | null }>,
  ): ElectionTermRow {
    const team = term.teamId ? teamNames.get(term.teamId) : undefined;
    return {
      id: term.id,
      electionId: term.electionId,
      electionCode: term.election.code,
      electionName: pickName(term.election.nameZh, term.election.nameVi, term.election.nameEn),
      employeeId: term.employeeId,
      employeeNo: term.employee.employeeNo,
      name: term.employee.displayName,
      deptName: pickName(
        term.employee.dept?.nameZh ?? null,
        term.employee.dept?.nameVi ?? null,
        term.employee.dept?.nameEn ?? null,
      ),
      teamName: team ? pickName(team.nameZh, team.nameVi, team.nameEn) : '',
      termNo: term.termNo,
      startDate: term.startDate.toISOString().slice(0, 10),
      endDate: term.endDate.toISOString().slice(0, 10),
      status: this.effectiveTermStatus(term.status as ElectionTermStatus, term.endDate),
      terminateReason: term.terminateReason,
    };
  }

  private effectiveTermStatus(status: ElectionTermStatus, endDate: Date): ElectionTermStatus {
    if (status !== 'ACTIVE') return status;
    const today = new Date();
    const end = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate()));
    const now = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    return end < now ? 'EXPIRED' : 'ACTIVE';
  }

  private toObjectionRow(row: {
    id: string;
    electionId: string;
    employeeId: string;
    candidateEmployeeId: string;
    reason: string;
    status: string;
    handledBy: string | null;
    handledAt: Date | null;
    handleNote: string | null;
    createdAt: Date;
    employee: { employeeNo: string; displayName: string };
    candidate: { employeeNo: string; displayName: string };
  }): ElectionObjectionRow {
    return {
      id: row.id,
      electionId: row.electionId,
      employeeId: row.employeeId,
      employeeNo: row.employee.employeeNo,
      employeeName: row.employee.displayName,
      candidateEmployeeId: row.candidateEmployeeId,
      candidateEmployeeNo: row.candidate.employeeNo,
      candidateName: row.candidate.displayName,
      reason: row.reason,
      status: row.status as ElectionObjectionRow['status'],
      handledBy: row.handledBy,
      handledAt: row.handledAt?.toISOString() ?? null,
      handleNote: row.handleNote,
      createdAt: row.createdAt.toISOString(),
    };
  }
}