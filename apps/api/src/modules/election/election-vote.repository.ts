import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OutboxEnqueuer } from '../../core/outbox/outbox-enqueuer.service';

/**
 * M4-05 数据访问：投票、评分快照、任期、公示异议。
 * 候选池与门槛规则仍由 ElectionRepository（M4-04）负责。
 */

export interface CandidateSnapshot {
  employeeId: string;
  employeeNo: string;
  nameZh: string | null;
  nameVi: string;
  nameEn: string | null;
  displayName: string;
  deptId: string;
  teamId: string | null;
  positionId: string | null;
  deptNameZh: string | null;
  deptNameVi: string | null;
  deptNameEn: string | null;
  teamNameZh: string | null;
  teamNameVi: string | null;
  teamNameEn: string | null;
  positionNameZh: string | null;
  positionNameVi: string | null;
  positionNameEn: string | null;
  metrics: {
    seniorityMonths?: number | null;
    appraisalScoreRate?: number | null;
    examScoreRate?: number | null;
    skillLevel?: number | null;
    requiredSkillLevel?: number | null;
  };
}

export interface VoteRecord {
  voterEmployeeId: string;
  candidateEmployeeId: string;
  choice: 'APPROVE' | 'REJECT' | 'ABSTAIN';
  updatedAt: Date;
}

export interface ScoreInsertRow {
  employeeId: string;
  teamId: string | null;
  metrics: Prisma.InputJsonValue;
  dimensionScores: Prisma.InputJsonValue;
  objectiveScore: number;
  voteApprove: number;
  voteReject: number;
  voteAbstain: number;
  voteApproveRate: number | null;
  finalScore: number;
  rank: number;
  elected: boolean;
  termLimitSkipped: boolean;
}

export interface TermInsertRow {
  electionId: string;
  employeeId: string;
  teamId: string | null;
  termNo: number;
  startDate: Date;
  endDate: Date;
  createdBy: string;
}

export interface TermHistoryRow {
  electionId: string;
  employeeId: string;
  teamId: string | null;
  status: 'ACTIVE' | 'EXPIRED' | 'TERMINATED';
  endDate: Date;
}

@Injectable()
export class ElectionVoteRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxEnqueuer,
  ) {}

  async findElection(id: string) {
    return this.prisma.election.findFirst({ where: { id, deletedAt: null } });
  }

  /** 可投票 / 可查看结果的批次（排除草稿与已删除），供投票页选择 */
  async findVotableElections() {
    return this.prisma.election.findMany({
      where: { deletedAt: null, status: { in: ['OPEN', 'CLOSED', 'PUBLISHED'] } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        code: true,
        nameZh: true,
        nameVi: true,
        nameEn: true,
        status: true,
        scopeDeptId: true,
        voteStartAt: true,
        voteEndAt: true,
      },
    });
  }

  /** 通过筛查的候选人数（选票人数，不按操作者数据范围裁剪） */
  async countEligibleCandidates(electionId: string): Promise<number> {
    return this.prisma.electionCandidate.count({
      where: { electionId, eligible: true },
    });
  }

  /** 批次范围内的部门子树路径（null = 全厂，返回 null） */
  async findScopePath(scopeDeptId: string | null): Promise<string | null | undefined> {
    if (!scopeDeptId) return null;
    const dept = await this.prisma.dept.findFirst({
      where: { id: scopeDeptId, deletedAt: null },
      select: { path: true },
    });
    return dept ? dept.path : undefined;
  }

  /** 通过筛查的候选人（带组织信息与快照指标），按操作者数据范围裁剪 */
  async findEligibleCandidates(
    electionId: string,
    visibleDeptIds: string[] | null,
    selfEmployeeId: string | null,
  ): Promise<CandidateSnapshot[]> {
    const and: Prisma.EmployeeWhereInput[] = [];
    if (selfEmployeeId) and.push({ id: selfEmployeeId });
    if (visibleDeptIds) and.push({ deptId: { in: visibleDeptIds } });

    const rows = await this.prisma.electionCandidate.findMany({
      where: { electionId, eligible: true, employee: { is: { deletedAt: null, AND: and } } },
      orderBy: { employee: { employeeNo: 'asc' } },
      select: {
        employeeId: true,
        metrics: true,
        employee: {
          select: {
            id: true,
            employeeNo: true,
            nameZh: true,
            nameVi: true,
            nameEn: true,
            displayName: true,
            deptId: true,
            teamId: true,
            positionId: true,
            dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
            position: { select: { nameZh: true, nameVi: true, nameEn: true } },
          },
        },
      },
    });
    const teamNames = await this.teamNameMap(rows.map((r) => r.employee.teamId));
    return rows.map((row) => {
      const emp = row.employee;
      const team = emp.teamId ? teamNames.get(emp.teamId) : undefined;
      return {
        employeeId: row.employeeId,
        employeeNo: emp.employeeNo,
        nameZh: emp.nameZh,
        nameVi: emp.nameVi,
        nameEn: emp.nameEn,
        displayName: emp.displayName,
        deptId: emp.deptId,
        teamId: emp.teamId,
        positionId: emp.positionId,
        deptNameZh: emp.dept?.nameZh ?? null,
        deptNameVi: emp.dept?.nameVi ?? null,
        deptNameEn: emp.dept?.nameEn ?? null,
        teamNameZh: team?.nameZh ?? null,
        teamNameVi: team?.nameVi ?? null,
        teamNameEn: team?.nameEn ?? null,
        positionNameZh: emp.position?.nameZh ?? null,
        positionNameVi: emp.position?.nameVi ?? null,
        positionNameEn: emp.position?.nameEn ?? null,
        metrics: (row.metrics ?? {}) as CandidateSnapshot['metrics'],
      };
    });
  }

  /** 批次范围内、在职且具备登录账号的员工（投票主体） */
  async findVoterEmployeeIds(electionId: string, scopePath: string | null): Promise<string[]> {
    const where: Prisma.EmployeeWhereInput = {
      deletedAt: null,
      employmentStatus: { not: 'RESIGNED' },
      user: { is: { deletedAt: null, status: 1 } },
    };
    if (scopePath) where.dept = { is: { path: { startsWith: scopePath } } };
    const rows = await this.prisma.employee.findMany({ where, select: { id: true } });
    void electionId;
    return rows.map((r) => r.id);
  }

  async findVotes(electionId: string): Promise<VoteRecord[]> {
    const rows = await this.prisma.electionVote.findMany({
      where: { electionId },
      select: { voterEmployeeId: true, candidateEmployeeId: true, choice: true, updatedAt: true },
    });
    return rows;
  }

  async findVotesByVoter(electionId: string, voterEmployeeId: string): Promise<VoteRecord[]> {
    const rows = await this.prisma.electionVote.findMany({
      where: { electionId, voterEmployeeId },
      select: { voterEmployeeId: true, candidateEmployeeId: true, choice: true, updatedAt: true },
    });
    return rows;
  }

  async upsertVote(params: {
    electionId: string;
    voterEmployeeId: string;
    candidateEmployeeId: string;
    choice: 'APPROVE' | 'REJECT' | 'ABSTAIN';
    comment: string | null;
  }): Promise<VoteRecord> {
    const row = await this.prisma.electionVote.upsert({
      where: {
        electionId_voterEmployeeId_candidateEmployeeId: {
          electionId: params.electionId,
          voterEmployeeId: params.voterEmployeeId,
          candidateEmployeeId: params.candidateEmployeeId,
        },
      },
      update: { choice: params.choice, comment: params.comment },
      create: {
        electionId: params.electionId,
        voterEmployeeId: params.voterEmployeeId,
        candidateEmployeeId: params.candidateEmployeeId,
        choice: params.choice,
        comment: params.comment,
      },
      select: { voterEmployeeId: true, candidateEmployeeId: true, choice: true, updatedAt: true },
    });
    return row;
  }

  /** 已投票员工数（至少投了一票） */
  async countVotedEmployees(electionId: string): Promise<number> {
    const groups = await this.prisma.electionVote.groupBy({
      by: ['voterEmployeeId'],
      where: { electionId },
    });
    return groups.length;
  }

  async countVotes(electionId: string): Promise<number> {
    return this.prisma.electionVote.count({ where: { electionId } });
  }

  /** 整批覆盖评分快照（结算幂等） */
  async replaceScores(electionId: string, rows: ScoreInsertRow[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.electionScore.deleteMany({ where: { electionId } });
      if (rows.length > 0) {
        await tx.electionScore.createMany({
          data: rows.map((row) => ({ electionId, ...row })),
        });
      }
    });
  }

  async findScores(electionId: string) {
    const rows = await this.prisma.electionScore.findMany({
      where: { electionId },
      orderBy: { rank: 'asc' },
      include: {
        employee: {
          select: {
            employeeNo: true,
            nameZh: true,
            nameVi: true,
            nameEn: true,
            displayName: true,
            deptId: true,
            dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
            position: { select: { nameZh: true, nameVi: true, nameEn: true } },
          },
        },
      },
    });
    const teamNames = await this.teamNameMap(rows.map((r) => r.teamId));
    return { rows, teamNames };
  }

  async findTermHistory(employeeIds: string[]): Promise<TermHistoryRow[]> {
    if (employeeIds.length === 0) return [];
    return this.prisma.electionTerm.findMany({
      where: { employeeId: { in: employeeIds } },
      select: { electionId: true, employeeId: true, teamId: true, status: true, endDate: true },
    });
  }

  async replaceTerms(electionId: string, rows: TermInsertRow[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.electionTerm.deleteMany({ where: { electionId } });
      if (rows.length > 0) await tx.electionTerm.createMany({ data: rows });
    });
  }

  /**
   * 发布公示（M5-06）：同一事务内覆盖任期 + 置 PUBLISHED + 写 `election.result.published`。
   * 任期与状态同进退，避免「已公示但无任期」的中间态；回滚则事件不落库。
   */
  async publishWithTerms(
    electionId: string,
    data: Prisma.ElectionUncheckedUpdateInput,
    rows: TermInsertRow[],
    payload: Record<string, unknown>,
    publishedAt: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.electionTerm.deleteMany({ where: { electionId } });
      if (rows.length > 0) await tx.electionTerm.createMany({ data: rows });
      await tx.election.update({ where: { id: electionId }, data });
      await this.outbox.enqueue(tx, {
        eventType: 'election.result.published',
        aggregateId: electionId,
        occurredAt: publishedAt,
        payload,
      });
    });
  }

  async findTermsByElection(electionId: string) {
    const rows = await this.prisma.electionTerm.findMany({
      where: { electionId },
      orderBy: [{ teamId: 'asc' }, { termNo: 'desc' }],
      include: {
        election: { select: { code: true, nameZh: true, nameVi: true, nameEn: true } },
        employee: {
          select: {
            employeeNo: true,
            nameZh: true,
            nameVi: true,
            nameEn: true,
            displayName: true,
            deptId: true,
            dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
          },
        },
      },
    });
    const teamNames = await this.teamNameMap(rows.map((r) => r.teamId));
    return { rows, teamNames };
  }

  async findTermsPage(params: {
    page: number;
    pageSize: number;
    status?: 'ACTIVE' | 'EXPIRED' | 'TERMINATED';
    year?: number;
    employeeId?: string;
    visibleDeptIds: string[] | null;
    selfEmployeeId: string | null;
  }) {
    const and: Prisma.ElectionTermWhereInput[] = [];
    if (params.status) and.push({ status: params.status });
    if (params.employeeId) and.push({ employeeId: params.employeeId });
    if (params.year) {
      and.push({ startDate: { gte: new Date(Date.UTC(params.year, 0, 1)) } });
      and.push({ startDate: { lt: new Date(Date.UTC(params.year + 1, 0, 1)) } });
    }
    if (params.selfEmployeeId) and.push({ employeeId: params.selfEmployeeId });
    if (params.visibleDeptIds) and.push({ employee: { is: { deptId: { in: params.visibleDeptIds } } } });
    const where: Prisma.ElectionTermWhereInput = and.length > 0 ? { AND: and } : {};
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.electionTerm.count({ where }),
      this.prisma.electionTerm.findMany({
        where,
        orderBy: [{ startDate: 'desc' }, { employee: { employeeNo: 'asc' } }],
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        include: {
          election: { select: { code: true, nameZh: true, nameVi: true, nameEn: true } },
          employee: {
            select: {
              employeeNo: true,
              nameZh: true,
              nameVi: true,
              nameEn: true,
              displayName: true,
              deptId: true,
              dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
            },
          },
        },
      }),
    ]);
    const teamNames = await this.teamNameMap(rows.map((r) => r.teamId));
    return { total, rows, teamNames };
  }

  async findTermById(id: string) {
    return this.prisma.electionTerm.findUnique({ where: { id } });
  }

  async terminateTerm(id: string, params: { userId: string; reason: string }): Promise<void> {
    await this.prisma.electionTerm.update({
      where: { id },
      data: {
        status: 'TERMINATED',
        terminatedAt: new Date(),
        terminatedBy: params.userId,
        terminateReason: params.reason,
      },
    });
  }

  async findObjections(electionId: string) {
    return this.prisma.electionObjection.findMany({
      where: { electionId },
      orderBy: { createdAt: 'desc' },
      include: {
        employee: { select: { employeeNo: true, nameZh: true, nameVi: true, nameEn: true, displayName: true, deptId: true } },
        candidate: { select: { employeeNo: true, nameZh: true, nameVi: true, nameEn: true, displayName: true } },
      },
    });
  }

  async countPendingObjections(electionId: string): Promise<number> {
    return this.prisma.electionObjection.count({ where: { electionId, status: 'PENDING' } });
  }

  async findObjectionByPair(
    electionId: string,
    employeeId: string,
    candidateEmployeeId: string,
  ) {
    return this.prisma.electionObjection.findFirst({
      where: { electionId, employeeId, candidateEmployeeId },
    });
  }

  async createObjection(params: {
    electionId: string;
    employeeId: string;
    candidateEmployeeId: string;
    reason: string;
  }) {
    return this.prisma.electionObjection.create({ data: params });
  }

  async findObjectionById(id: string) {
    return this.prisma.electionObjection.findUnique({ where: { id } });
  }

  async handleObjection(id: string, params: {
    status: 'ACCEPTED' | 'REJECTED';
    handledBy: string;
    handleNote: string;
  }): Promise<void> {
    await this.prisma.electionObjection.update({
      where: { id },
      data: { status: params.status, handledBy: params.handledBy, handledAt: new Date(), handleNote: params.handleNote },
    });
  }

  /** 技能达标率重算所需矩阵：员工已持等级 + 岗位要求等级 */
  async findSkillMatrix(employeeIds: string[], positionIds: string[]) {
    const [held, required] = await Promise.all([
      employeeIds.length > 0
        ? this.prisma.employeeSkill.findMany({
            where: { employeeId: { in: employeeIds } },
            select: { employeeId: true, skillId: true, level: true },
          })
        : Promise.resolve([]),
      positionIds.length > 0
        ? this.prisma.positionSkill.findMany({
            where: { positionId: { in: positionIds } },
            select: { positionId: true, skillId: true, requiredLevel: true },
          })
        : Promise.resolve([]),
    ]);
    return { held, required };
  }

  async updateElection(
    id: string,
    data: Prisma.ElectionUncheckedUpdateInput,
  ): Promise<void> {
    await this.prisma.election.update({ where: { id }, data });
  }

  private async teamNameMap(
    teamIds: Array<string | null>,
  ): Promise<Map<string, { nameZh: string; nameVi: string; nameEn: string | null }>> {
    const ids = Array.from(new Set(teamIds.filter((id): id is string => Boolean(id))));
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.dept.findMany({
      where: { id: { in: ids } },
      select: { id: true, nameZh: true, nameVi: true, nameEn: true },
    });
    return new Map(rows.map((row) => [row.id, { nameZh: row.nameZh, nameVi: row.nameVi, nameEn: row.nameEn }]));
  }
}