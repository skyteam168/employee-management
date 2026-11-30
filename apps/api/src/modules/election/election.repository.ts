import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ElectionCandidateRow,
  ElectionFailReason,
  ElectionListItem,
  ElectionRule,
  ElectionStatus,
} from '@em/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface ElectionPageFilter {
  page: number;
  pageSize: number;
  year?: number;
  status?: ElectionStatus;
  keyword?: string;
}

export interface CandidateScope {
  /** null = 全厂可见；否则仅这些部门（含子树已在调用方展开） */
  visibleDeptIds: string[] | null;
  /** 非 null 时只能看自己（普通员工数据范围） */
  selfEmployeeId: string | null;
}

export interface CandidatePageFilter extends CandidateScope {
  electionId: string;
  page: number;
  pageSize: number;
  keyword?: string;
  /** true = 只看通过；false = 只看淘汰；undefined = 全部 */
  eligible?: boolean;
  reason?: ElectionFailReason;
}

export interface ScreeningEmployee {
  id: string;
  employeeNo: string;
  nameZh: string | null;
  nameVi: string;
  nameEn: string | null;
  displayName: string;
  deptId: string;
  teamId: string | null;
  positionId: string | null;
  hireDate: Date | null;
  deptNameZh: string | null;
  deptNameVi: string | null;
  deptNameEn: string | null;
  teamNameZh: string | null;
  teamNameVi: string | null;
  teamNameEn: string | null;
  positionNameZh: string | null;
  positionNameVi: string | null;
  positionNameEn: string | null;
}

export interface CandidateSnapshotInput {
  employeeId: string;
  eligible: boolean;
  failReasons: ElectionFailReason[];
  metrics: ElectionCandidateRow;
}

interface CandidateMetricsJson {
  seniorityMonths: number | null;
  appraisalGrades: string[];
  appraisalScoreRate: number | null;
  examSampleCount: number;
  examScoreRate: number | null;
  examPassRate: number | null;
  skillLevel: number | null;
  requiredSkillLevel: number | null;
}

/**
 * 评选资格门槛（M4-04）数据访问层：只放 Prisma 查询，判定口径在 `election-eligibility.util.ts`。
 * 批次用软删（deletedAt），候选池每次筛查整批覆盖（事务在 service）。
 */
@Injectable()
export class ElectionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 批次分页（列表带候选池人数与通过人数，用 groupBy 汇总避免 N+1） */
  async findPage(filter: ElectionPageFilter): Promise<{ total: number; rows: ElectionListItem[] }> {
    const where: Prisma.ElectionWhereInput = {
      deletedAt: null,
      ...(filter.year ? { year: filter.year } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.keyword
        ? {
            OR: [
              { code: { contains: filter.keyword } },
              { nameZh: { contains: filter.keyword } },
              { nameVi: { contains: filter.keyword } },
            ],
          }
        : {}),
    };
    const [total, list] = await Promise.all([
      this.prisma.election.count({ where }),
      this.prisma.election.findMany({
        where,
        orderBy: [{ year: 'desc' }, { baseDate: 'desc' }, { createdAt: 'desc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
    ]);
    if (list.length === 0) return { total, rows: [] };

    const ids = list.map((e) => e.id);
    const [grouped, depts, positions] = await Promise.all([
      this.prisma.electionCandidate.groupBy({
        by: ['electionId', 'eligible'],
        where: { electionId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.dept.findMany({
        where: { id: { in: list.map((e) => e.scopeDeptId).filter((v): v is string => !!v) } },
        select: { id: true, nameZh: true },
      }),
      this.prisma.position.findMany({
        select: { id: true, nameZh: true },
      }),
    ]);
    const deptMap = new Map(depts.map((d) => [d.id, d.nameZh]));
    const posMap = new Map(positions.map((p) => [p.id, p.nameZh]));
    const countMap = new Map<string, { candidateCount: number; eligibleCount: number }>();
    for (const g of grouped) {
      const cur = countMap.get(g.electionId) ?? { candidateCount: 0, eligibleCount: 0 };
      cur.candidateCount += g._count._all;
      if (g.eligible) cur.eligibleCount += g._count._all;
      countMap.set(g.electionId, cur);
    }

    return {
      total,
      rows: list.map((e) => {
        const counts = countMap.get(e.id) ?? { candidateCount: 0, eligibleCount: 0 };
        const positionIds = this.splitPositions(e.positionScope);
        return {
          id: e.id,
          code: e.code,
          nameZh: e.nameZh,
          nameVi: e.nameVi,
          nameEn: e.nameEn,
          year: e.year,
          baseDate: this.dateKey(e.baseDate),
          status: e.status as ElectionStatus,
          scopeDeptId: e.scopeDeptId,
          scopeDeptNameZh: e.scopeDeptId ? (deptMap.get(e.scopeDeptId) ?? null) : null,
          positionIds,
          positionNamesZh: positionIds.map((id) => posMap.get(id)).filter((v): v is string => !!v),
          candidateCount: counts.candidateCount,
          eligibleCount: counts.eligibleCount,
          screenedAt: e.screenedAt ? e.screenedAt.toISOString() : null,
          updatedAt: e.updatedAt.toISOString(),
        } satisfies ElectionListItem;
      }),
    };
  }

  async findById(id: string) {
    return this.prisma.election.findFirst({ where: { id, deletedAt: null } });
  }

  /** 按业务编号（EL-YYYY-NNNN）查批次 id（M6-20：Agent 按编号查询入口） */
  async findIdByCode(code: string): Promise<string | null> {
    const row = await this.prisma.election.findFirst({
      where: { code, deletedAt: null },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  async findDetail(id: string) {
    return this.prisma.election.findFirst({
      where: { id, deletedAt: null },
      include: { rules: true },
    });
  }

  async findRules(electionId: string): Promise<Array<{ type: string; enabled: boolean; params: unknown }>> {
    return this.prisma.electionRule.findMany({
      where: { electionId },
      select: { type: true, enabled: true, params: true },
    });
  }

  /** 按年度生成下一个批次编号 EL-YYYY-NNNN（含已软删的，避免编号复用） */
  async nextCode(year: number): Promise<string> {
    const prefix = `EL-${year}-`;
    const last = await this.prisma.election.findFirst({
      where: { code: { startsWith: prefix } },
      orderBy: { code: 'desc' },
      select: { code: true },
    });
    const seq = last ? Number(last.code.slice(prefix.length)) + 1 : 1;
    return `${prefix}${String(Number.isFinite(seq) ? seq : 1).padStart(4, '0')}`;
  }

  async create(data: {
    code: string;
    nameZh: string;
    nameVi: string;
    nameEn: string | null;
    year: number;
    baseDate: Date;
    scopeDeptId: string | null;
    positionScope: string | null;
    remark: string | null;
    rules: ElectionRule[];
    createdBy: string;
  }) {
    return this.prisma.election.create({
      data: {
        code: data.code,
        nameZh: data.nameZh,
        nameVi: data.nameVi,
        nameEn: data.nameEn,
        year: data.year,
        baseDate: data.baseDate,
        scopeDeptId: data.scopeDeptId,
        positionScope: data.positionScope,
        remark: data.remark,
        createdBy: data.createdBy,
        updatedBy: data.createdBy,
        rules: {
          create: data.rules.map((r) => ({
            type: r.type,
            enabled: r.enabled,
            params: r.params as unknown as Prisma.InputJsonValue,
          })),
        },
      },
    });
  }

  async updateBasic(
    id: string,
    data: {
      nameZh: string;
      nameVi: string;
      nameEn: string | null;
      year: number;
      baseDate: Date;
      scopeDeptId: string | null;
      positionScope: string | null;
      remark: string | null;
      updatedBy: string;
    },
  ) {
    return this.prisma.election.update({
      where: { id },
      data: { ...data, version: { increment: 1 } },
    });
  }

  async softDelete(id: string, updatedBy: string) {
    return this.prisma.election.update({
      where: { id },
      data: { deletedAt: new Date(), updatedBy, version: { increment: 1 } },
    });
  }

  /** 规则整体覆盖写（4 条），事务内先删后建 */
  async replaceRules(electionId: string, rules: ElectionRule[]) {
    await this.prisma.$transaction([
      this.prisma.electionRule.deleteMany({ where: { electionId } }),
      this.prisma.electionRule.createMany({
        data: rules.map((r) => ({
          electionId,
          type: r.type,
          enabled: r.enabled,
          params: r.params as unknown as Prisma.InputJsonValue,
        })),
      }),
    ]);
  }

  /** 候选池整批覆盖（事务内删旧写新），返回写入行数 */
  async replaceCandidates(electionId: string, rows: CandidateSnapshotInput[], screenedBy: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.electionCandidate.deleteMany({ where: { electionId } });
      if (rows.length > 0) {
        await tx.electionCandidate.createMany({
          data: rows.map((r) => ({
            electionId,
            employeeId: r.employeeId,
            eligible: r.eligible,
            failReasons: r.failReasons as unknown as Prisma.InputJsonValue,
            metrics: r.metrics as unknown as Prisma.InputJsonValue,
          })),
        });
      }
      await tx.election.update({
        where: { id: electionId },
        data: {
          status: 'SCREENING',
          screenedAt: new Date(),
          screenedBy,
          version: { increment: 1 },
        },
      });
    });
    return rows.length;
  }

  /** 候选池员工集合：部门子树 ∩ 数据范围 ∩ 岗位范围 ∩ 在职 */
  async findScreeningEmployees(params: {
    scopeDeptId: string | null;
    positionIds: string[];
    visibleDeptIds: string[] | null;
    selfEmployeeId: string | null;
  }): Promise<ScreeningEmployee[]> {
    const and: Prisma.EmployeeWhereInput[] = [];
    if (params.selfEmployeeId) and.push({ id: params.selfEmployeeId });
    if (params.visibleDeptIds) and.push({ deptId: { in: params.visibleDeptIds } });
    if (params.scopeDeptId) {
      const dept = await this.prisma.dept.findFirst({
        where: { id: params.scopeDeptId, deletedAt: null },
        select: { path: true },
      });
      if (!dept) return [];
      and.push({ dept: { is: { path: { startsWith: dept.path } } } });
    }
    if (params.positionIds.length > 0) and.push({ positionId: { in: params.positionIds } });

    const rows = await this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: { not: 'RESIGNED' },
        AND: and,
      },
      orderBy: [{ employeeNo: 'asc' }],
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
        hireDate: true,
        dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
        position: { select: { nameZh: true, nameVi: true, nameEn: true } },
      },
    });
    const teamNames = await this.teamNameMap(rows.map((r) => r.teamId));
    return rows.map((r) => {
      const team = r.teamId ? teamNames.get(r.teamId) : undefined;
      return {
        id: r.id,
        employeeNo: r.employeeNo,
        nameZh: r.nameZh,
        nameVi: r.nameVi,
        nameEn: r.nameEn,
        displayName: r.displayName,
        deptId: r.deptId,
        teamId: r.teamId,
        positionId: r.positionId,
        hireDate: r.hireDate,
        deptNameZh: r.dept?.nameZh ?? null,
        deptNameVi: r.dept?.nameVi ?? null,
        deptNameEn: r.dept?.nameEn ?? null,
        teamNameZh: team?.nameZh ?? null,
        teamNameVi: team?.nameVi ?? null,
        teamNameEn: team?.nameEn ?? null,
        positionNameZh: r.position?.nameZh ?? null,
        positionNameVi: r.position?.nameVi ?? null,
        positionNameEn: r.position?.nameEn ?? null,
      };
    });
  }

  /** 已生效考核（基准日前，按结束日倒序；上限取最近 6 条足够判定） */
  async findApprovedAppraisals(employeeIds: string[], baseDate: Date) {
    if (employeeIds.length === 0) return [];
    return this.prisma.appraisalRecord.findMany({
      where: {
        employeeId: { in: employeeIds },
        status: 'APPROVED',
        periodEnd: { lte: baseDate },
        deletedAt: null,
      },
      orderBy: [{ employeeId: 'asc' }, { periodEnd: 'desc' }],
      select: { employeeId: true, periodStart: true, gradeLevel: true, totalScore: true, maxScore: true },
    });
  }

  /** 基准日前 N 天内已发布的成绩（同人同任务取最新一次由 service 去重） */
  async findPublishedAttempts(employeeIds: string[], from: Date, to: Date) {
    if (employeeIds.length === 0) return [];
    return this.prisma.examAttempt.findMany({
      where: {
        employeeId: { in: employeeIds },
        publishedAt: { not: null, gte: from, lte: to },
        gradingStatus: 'GRADED',
      },
      orderBy: [{ employeeId: 'asc' }, { publishedAt: 'desc' }],
      select: {
        employeeId: true,
        taskId: true,
        publishedAt: true,
        score: true,
        passed: true,
        paper: { select: { totalScore: true } },
      },
    });
  }

  /** 员工技能等级（skillId → level） */
  async findEmployeeSkills(employeeIds: string[]): Promise<Array<{ employeeId: string; skillId: string; level: number }>> {
    if (employeeIds.length === 0) return [];
    return this.prisma.employeeSkill.findMany({
      where: { employeeId: { in: employeeIds } },
      select: { employeeId: true, skillId: true, level: true },
    });
  }

  /** 岗位技能要求（指定岗位集合） */
  async findPositionSkills(positionIds: string[]) {
    if (positionIds.length === 0) return [];
    return this.prisma.positionSkill.findMany({
      where: { positionId: { in: positionIds } },
      select: { positionId: true, skillId: true, requiredLevel: true },
    });
  }

  /** 当前启用考核模板的等级清单（校验 acceptedGrades 是否合法 + 前端下拉） */
  async findAppraisalGrades(): Promise<string[]> {
    const grades = await this.prisma.appraisalTemplateGrade.findMany({
      where: { template: { deletedAt: null } },
      select: { level: true },
      distinct: ['level'],
      orderBy: { level: 'asc' },
    });
    return grades.map((g) => g.level);
  }

  /** 候选池分页（按通过在前、工号升序；按数据范围裁剪） */
  async findCandidates(filter: CandidatePageFilter): Promise<{ total: number; rows: ElectionCandidateRow[] }> {
    const where = this.candidateWhere(filter.electionId, filter, {
      ...(filter.eligible === undefined ? {} : { eligible: filter.eligible }),
      ...(filter.keyword ? { employeeNoLike: filter.keyword } : {}),
    });
    const [total, rows] = await Promise.all([
      this.prisma.electionCandidate.count({ where }),
      this.prisma.electionCandidate.findMany({
        where,
        orderBy: [{ eligible: 'desc' }, { employee: { employeeNo: 'asc' } }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
        include: {
          employee: {
            select: {
              id: true,
              employeeNo: true,
              nameZh: true,
              nameVi: true,
              nameEn: true,
              displayName: true,
              teamId: true,
              dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
              position: { select: { nameZh: true, nameVi: true, nameEn: true } },
            },
          },
        },
      }),
    ]);
    const teamNames = await this.teamNameMap(rows.map((r) => r.employee.teamId));
    const mapped = rows.map((r) =>
      this.toCandidateRow(r.employee, r.employee.id, r.id, r.eligible, r.failReasons, r.metrics, teamNames),
    );
    const filtered = filter.reason ? mapped.filter((r) => r.failReasons.includes(filter.reason as ElectionFailReason)) : mapped;
    return { total: filter.reason ? filtered.length : total, rows: filtered };
  }

  /** 全部候选（导出用，不含分页；按数据范围裁剪） */
  async findAllCandidates(electionId: string, scope: CandidateScope): Promise<ElectionCandidateRow[]> {
    const rows = await this.prisma.electionCandidate.findMany({
      where: this.candidateWhere(electionId, scope, {}),
      orderBy: [{ eligible: 'desc' }, { employee: { employeeNo: 'asc' } }],
      include: {
        employee: {
          select: {
            id: true,
            employeeNo: true,
            nameZh: true,
            nameVi: true,
            nameEn: true,
            displayName: true,
            teamId: true,
            dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
            position: { select: { nameZh: true, nameVi: true, nameEn: true } },
          },
        },
      },
    });
    const teamNames = await this.teamNameMap(rows.map((r) => r.employee.teamId));
    return rows.map((r) =>
      this.toCandidateRow(r.employee, r.employee.id, r.id, r.eligible, r.failReasons, r.metrics, teamNames),
    );
  }

  /** 候选人单行（按批次 + 员工） */
  async findCandidate(electionId: string, employeeId: string) {
    return this.prisma.electionCandidate.findFirst({
      where: { electionId, employeeId },
      select: { id: true, eligible: true },
    });
  }

  /** 淘汰原因分布原始数据（数据范围内，只取 failReasons） */
  async findCandidateFailReasons(electionId: string, scope: CandidateScope) {
    const rows = await this.prisma.electionCandidate.findMany({
      where: this.candidateWhere(electionId, scope, { eligible: false }),
      select: { failReasons: true },
    });
    return rows.map((r) => (Array.isArray(r.failReasons) ? (r.failReasons as ElectionFailReason[]) : []));
  }

  /** 按数据范围裁剪的候选 where（keyword 同时匹配工号 / 三种姓名） */
  private candidateWhere(
    electionId: string,
    scope: CandidateScope,
    extra: { eligible?: boolean; employeeNoLike?: string },
  ): Prisma.ElectionCandidateWhereInput {
    const employeeIs: Prisma.EmployeeWhereInput = {
      ...(scope.selfEmployeeId ? { id: scope.selfEmployeeId } : {}),
      ...(scope.visibleDeptIds ? { deptId: { in: scope.visibleDeptIds } } : {}),
      ...(extra.employeeNoLike
        ? {
            OR: [
              { employeeNo: { contains: extra.employeeNoLike } },
              { displayName: { contains: extra.employeeNoLike } },
              { nameZh: { contains: extra.employeeNoLike } },
              { nameVi: { contains: extra.employeeNoLike } },
            ],
          }
        : {}),
    };
    const hasEmployeeFilter = Object.keys(employeeIs).length > 0;
    return {
      electionId,
      ...(extra.eligible === undefined ? {} : { eligible: extra.eligible }),
      ...(hasEmployeeFilter ? { employee: { is: employeeIs } } : {}),
    };
  }

  private async teamNameMap(
    teamIds: Array<string | null>,
  ): Promise<Map<string, { nameZh: string; nameVi: string; nameEn: string | null }>> {
    const ids = Array.from(new Set(teamIds.filter((v): v is string => !!v)));
    if (ids.length === 0) return new Map();
    const depts = await this.prisma.dept.findMany({
      where: { id: { in: ids } },
      select: { id: true, nameZh: true, nameVi: true, nameEn: true },
    });
    return new Map(depts.map((d) => [d.id, { nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn }]));
  }

  private toCandidateRow(
    employee: {
      employeeNo: string;
      nameZh: string | null;
      nameVi: string;
      nameEn: string | null;
      displayName: string;
      teamId: string | null;
      dept: { nameZh: string; nameVi: string; nameEn: string | null } | null;
      position: { nameZh: string; nameVi: string; nameEn: string | null } | null;
    },
    employeeId: string,
    _snapshotId: string,
    eligible: boolean,
    failReasons: Prisma.JsonValue,
    metrics: Prisma.JsonValue,
    teamNames: Map<string, { nameZh: string; nameVi: string; nameEn: string | null }>,
  ): ElectionCandidateRow {
    const m = (metrics ?? {}) as unknown as CandidateMetricsJson;
    const team = employee.teamId ? teamNames.get(employee.teamId) : undefined;
    return {
      employeeId,
      employeeNo: employee.employeeNo,
      nameZh: employee.nameZh,
      nameVi: employee.nameVi,
      nameEn: employee.nameEn,
      displayName: employee.displayName,
      deptNameZh: employee.dept?.nameZh ?? null,
      deptNameVi: employee.dept?.nameVi ?? null,
      deptNameEn: employee.dept?.nameEn ?? null,
      teamNameZh: team?.nameZh ?? null,
      teamNameVi: team?.nameVi ?? null,
      teamNameEn: team?.nameEn ?? null,
      positionNameZh: employee.position?.nameZh ?? null,
      positionNameVi: employee.position?.nameVi ?? null,
      positionNameEn: employee.position?.nameEn ?? null,
      eligible,
      failReasons: Array.isArray(failReasons) ? (failReasons as ElectionFailReason[]) : [],
      seniorityMonths: m.seniorityMonths ?? null,
      appraisalGrades: m.appraisalGrades ?? [],
      appraisalScoreRate: m.appraisalScoreRate ?? null,
      examSampleCount: m.examSampleCount ?? 0,
      examScoreRate: m.examScoreRate ?? null,
      examPassRate: m.examPassRate ?? null,
      skillLevel: m.skillLevel ?? null,
      requiredSkillLevel: m.requiredSkillLevel ?? null,
    };
  }

  private splitPositions(value: string | null): string[] {
    if (!value) return [];
    return value
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
  }

  private dateKey(date: Date): string {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}