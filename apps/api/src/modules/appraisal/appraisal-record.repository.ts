import { Injectable } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import { Prisma } from '@prisma/client';
import type { AppraisalRecordStatus } from '@prisma/client';
import { BizException } from '../../common/exceptions/biz.exception';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { ResolvedScope } from '../../core/context/auth-context';
import { OutboxEnqueuer } from '../../core/outbox/outbox-enqueuer.service';
import type {
  AppraisalDistributionEmployee,
  AppraisalDistributionRow,
} from './appraisal-distribution.util';

/** 员工最小投影：列表只要工号姓名部门，不带敏感字段 */
const employeeSelect = {
  id: true,
  employeeNo: true,
  displayName: true,
  deptId: true,
  dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
} satisfies Prisma.EmployeeSelect;

export const recordListInclude = {
  employee: { select: employeeSelect },
} satisfies Prisma.AppraisalRecordInclude;

export const recordDetailInclude = {
  employee: { select: employeeSelect },
  scores: { orderBy: [{ sortOrder: 'asc' as const }, { nameZh: 'asc' as const }] },
  events: { orderBy: [{ createdAt: 'asc' as const }] },
} satisfies Prisma.AppraisalRecordInclude;

export type AppraisalRecordRow = Prisma.AppraisalRecordGetPayload<{ include: typeof recordListInclude }>;
export type AppraisalRecordDetailRow = Prisma.AppraisalRecordGetPayload<{
  include: typeof recordDetailInclude;
}>;
export type AppraisalTemplateRow = Prisma.AppraisalTemplateGetPayload<{
  include: { indicators: true; grades: true };
}>;

export interface AppraisalListFilter {
  keyword?: string;
  status?: string;
  /** 多状态筛选（M2-05 员工档案只取「已通过 / 申诉中」） */
  statusIn?: AppraisalRecordStatus[];
  employeeId?: string;
  deptId?: string;
  /** M6-21：部门子树（path 前缀），分布统计用；与 deptId 互斥优先 */
  deptPathPrefix?: string;
  templateId?: string;
  from?: Date;
  to?: Date;
  scope: ResolvedScope;
}

/** 指标得分写入（指标名称/权重/满分均来自模板快照） */
export interface ScoreWriteData {
  indicatorId: string;
  nameZh: string;
  nameVi: string;
  nameEn: string | null;
  weight: number;
  maxScore: number;
  score: number;
  sortOrder: number;
  remark: string | null;
}

/** 记录主表写入（已由 service 校验并算好总分/等级） */
export interface RecordWriteData {
  employeeId: string;
  deptId: string | null;
  templateId: string;
  templateCode: string;
  templateNameZh: string;
  templateNameVi: string;
  templateNameEn: string | null;
  periodStart: Date;
  periodEnd: Date;
  totalScore: number;
  maxScore: number;
  gradeLevel: string | null;
  gradeNameZh: string | null;
  gradeNameVi: string | null;
  gradeNameEn: string | null;
  appraiserId: string | null;
  appraiserName: string | null;
  remark: string | null;
  scores: ScoreWriteData[];
}

export interface EventWriteData {
  type:
    | 'CREATE'
    | 'UPDATE'
    | 'SUBMIT'
    | 'APPROVE'
    | 'REJECT'
    | 'APPEAL'
    | 'APPEAL_WITHDRAW'
    | 'APPEAL_MAINTAIN'
    | 'APPEAL_ADJUST'
    | 'DELETE';
  fromStatus?: AppraisalRecordStatus | null;
  toStatus?: AppraisalRecordStatus | null;
  actorId?: string | null;
  actorName?: string | null;
  comment?: string | null;
  scoreBefore?: number | null;
  scoreAfter?: number | null;
}

/** 编号冲突（并发下两年份同时取到同一序号）→ 重试 */
const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * 考核记录数据访问（M2-04）。
 * - 数据范围在 buildWhere 里强制拼装，调用方无法绕过（rule.md §4.3）；
 * - 删除一律软删，状态流转带版本号做乐观锁；
 * - 指标得分与流程轨迹随时间线保存，模板快照写在记录里。
 */
@Injectable()
export class AppraisalRecordRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxEnqueuer,
  ) {}

  /** 数据范围 → where 片段：被考核员工部门在范围内，或记录就是本人的 */
  private scopeWhere(scope: ResolvedScope): Prisma.AppraisalRecordWhereInput {
    if (scope.all) return {};
    const or: Prisma.AppraisalRecordWhereInput[] = [];
    if (scope.deptIds.length > 0) or.push({ employee: { deptId: { in: scope.deptIds } } });
    if (scope.selfEmployeeId) or.push({ employeeId: scope.selfEmployeeId });
    return or.length > 0 ? { OR: or } : { id: { in: [] } };
  }

  private buildWhere(filter: AppraisalListFilter): Prisma.AppraisalRecordWhereInput {
    const and: Prisma.AppraisalRecordWhereInput[] = [{ deletedAt: null }, this.scopeWhere(filter.scope)];

    if (filter.employeeId) and.push({ employeeId: filter.employeeId });
    if (filter.deptId) and.push({ employee: { deptId: filter.deptId } });
    if (filter.deptPathPrefix) and.push({ employee: { dept: { path: { startsWith: filter.deptPathPrefix } } } });
    if (filter.templateId) and.push({ templateId: filter.templateId });
    if (filter.status) {
      and.push({ status: filter.status as NonNullable<Prisma.AppraisalRecordWhereInput['status']> });
    }
    if (filter.statusIn && filter.statusIn.length > 0) {
      and.push({ status: { in: filter.statusIn } });
    }
    if (filter.from || filter.to) {
      and.push({
        periodStart: {
          ...(filter.from ? { gte: filter.from } : {}),
          ...(filter.to ? { lte: filter.to } : {}),
        },
      });
    }
    if (filter.keyword) {
      const keyword = filter.keyword.trim();
      and.push({
        OR: [
          { code: { contains: keyword } },
          { templateCode: { contains: keyword } },
          { templateNameZh: { contains: keyword } },
          { employee: { employeeNo: { contains: keyword } } },
          { employee: { displayName: { contains: keyword } } },
        ],
      });
    }
    return { AND: and };
  }

  async page(
    filter: AppraisalListFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: AppraisalRecordRow[]; total: number }> {
    const where = this.buildWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.appraisalRecord.findMany({
        where,
        include: recordListInclude,
        orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.appraisalRecord.count({ where }),
    ]);
    return { items, total };
  }

  /** 详情按范围取，越权与不存在同样返回 null，由 service 转 404 */
  findDetail(id: string, scope: ResolvedScope): Promise<AppraisalRecordDetailRow | null> {
    return this.prisma.appraisalRecord.findFirst({
      where: { AND: [{ id, deletedAt: null }, this.scopeWhere(scope)] },
      include: recordDetailInclude,
    });
  }

  /**
   * 员工考核结果列表（员工档案 / 360 视图用）：只取给定状态，按期间倒序。
   * 数据范围仍由 buildWhere 强制拼装，调用方无法绕过。
   */
  pageEmployeeResults(
    employeeId: string,
    statuses: AppraisalRecordStatus[],
    scope: ResolvedScope,
    take: number,
  ): Promise<{ items: AppraisalRecordRow[]; total: number }> {
    return this.page({ employeeId, statusIn: statuses, scope }, 1, take);
  }

  /**
   * 批量取每个员工最近一次考核结果（M2-05 员工列表「最近考核」）。
   * 先按员工聚合最大期间，再取该期间内的记录；同期间按复核时间 / 创建时间倒序，每人保留首条。
   * 数据范围之外的员工自然查不到，由调用方决定不返回。
   */
  async latestEmployeeResults(
    employeeIds: string[],
    statuses: AppraisalRecordStatus[],
    scope: ResolvedScope,
  ): Promise<AppraisalRecordRow[]> {
    if (employeeIds.length === 0) return [];

    const base: Prisma.AppraisalRecordWhereInput = {
      deletedAt: null,
      employeeId: { in: employeeIds },
      status: { in: statuses },
    };
    const groups = await this.prisma.appraisalRecord.groupBy({
      by: ['employeeId'],
      where: { AND: [base, this.scopeWhere(scope)] },
      _max: { periodStart: true },
    });
    const latestPeriods = groups
      .filter((row) => row._max.periodStart !== null)
      .map((row) => ({ employeeId: row.employeeId, periodStart: row._max.periodStart as Date }));
    if (latestPeriods.length === 0) return [];

    const rows = await this.prisma.appraisalRecord.findMany({
      where: {
        AND: [{ deletedAt: null, status: { in: statuses }, OR: latestPeriods }, this.scopeWhere(scope)],
      },
      include: recordListInclude,
      orderBy: [{ periodStart: 'desc' }, { reviewedAt: 'desc' }, { createdAt: 'desc' }],
    });

    const seen = new Set<string>();
    const result: AppraisalRecordRow[] = [];
    for (const row of rows) {
      if (seen.has(row.employeeId)) continue;
      seen.add(row.employeeId);
      result.push(row);
    }
    return result;
  }

  /** 写操作只按 id 取（权限与数据范围由 service 用 findDetail 判断过） */
  findById(id: string): Promise<AppraisalRecordDetailRow | null> {
    return this.prisma.appraisalRecord.findFirst({
      where: { id, deletedAt: null },
      include: recordDetailInclude,
    });
  }

  /** M6-21：考核分布用的行投影（不分页；只要统计字段，不带逐指标明细） */
  async findDistributionRows(filter: AppraisalListFilter): Promise<AppraisalDistributionRow[]> {
    const rows = await this.prisma.appraisalRecord.findMany({
      where: this.buildWhere(filter),
      select: {
        id: true,
        code: true,
        employeeId: true,
        gradeLevel: true,
        gradeNameZh: true,
        periodStart: true,
        periodEnd: true,
        totalScore: true,
        maxScore: true,
        status: true,
        reviewedAt: true,
        createdAt: true,
        employee: {
          select: {
            employeeNo: true,
            displayName: true,
            deptId: true,
            departmentId: true,
            teamId: true,
          },
        },
      },
      orderBy: [{ periodStart: 'desc' }, { reviewedAt: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      employeeId: row.employeeId,
      employeeNo: row.employee.employeeNo,
      displayName: row.employee.displayName,
      deptId: row.employee.deptId,
      departmentId: row.employee.departmentId,
      teamId: row.employee.teamId,
      gradeLevel: row.gradeLevel,
      gradeNameZh: row.gradeNameZh,
      periodStart: row.periodStart.toISOString(),
      periodEnd: row.periodEnd.toISOString(),
      totalScore: Number(row.totalScore),
      maxScore: Number(row.maxScore),
      status: row.status,
      effectiveAt: (row.reviewedAt ?? row.createdAt).toISOString(),
    }));
  }

  /** M6-21：coverage 分母——数据范围内在职（PROBATION / ACTIVE）员工 */
  findScopeEmployees(scope: ResolvedScope, deptPathPrefix?: string): Promise<AppraisalDistributionEmployee[]> {
    const or: Prisma.EmployeeWhereInput[] = [];
    if (scope.deptIds.length > 0) or.push({ deptId: { in: scope.deptIds } });
    if (scope.selfEmployeeId) or.push({ id: scope.selfEmployeeId });
    return this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: { in: ['PROBATION', 'ACTIVE'] },
        ...(deptPathPrefix ? { dept: { path: { startsWith: deptPathPrefix } } } : {}),
        ...(scope.all ? {} : or.length > 0 ? { OR: or } : { id: { in: [] } }),
      },
      select: { id: true, deptId: true, departmentId: true, teamId: true },
    });
  }

  /** 部门 / 班组 id → 名称（分布分组标签） */
  async findDeptLabels(ids: string[]): Promise<Record<string, string>> {
    if (ids.length === 0) return {};
    const rows = await this.prisma.dept.findMany({
      where: { id: { in: ids } },
      select: { id: true, nameZh: true },
    });
    return Object.fromEntries(rows.map((row) => [row.id, row.nameZh]));
  }

  /** 部门路径（deptId 按子树语义筛选时用） */
  async findDeptPath(deptId: string): Promise<string | null> {
    const dept = await this.prisma.dept.findFirst({
      where: { id: deptId, deletedAt: null },
      select: { path: true },
    });
    return dept?.path ?? null;
  }

  findEmployee(id: string) {
    return this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, employeeNo: true, displayName: true, deptId: true, employmentStatus: true },
    });
  }

  /** 取启用中的模板（含指标与评分区间），模板停用/归档时不能用于考核 */
  findActiveTemplate(id: string): Promise<AppraisalTemplateRow | null> {
    return this.prisma.appraisalTemplate.findFirst({
      where: { id, deletedAt: null, status: 'ACTIVE' },
      include: { indicators: { orderBy: { sortOrder: 'asc' } }, grades: { orderBy: { minScore: 'desc' } } },
    });
  }

  findTemplate(id: string): Promise<AppraisalTemplateRow | null> {
    return this.prisma.appraisalTemplate.findFirst({
      where: { id, deletedAt: null },
      include: { indicators: { orderBy: { sortOrder: 'asc' } }, grades: { orderBy: { minScore: 'desc' } } },
    });
  }

  async summary(filter: AppraisalListFilter): Promise<{
    total: number;
    byStatus: Record<string, number>;
    avgScore: number;
  }> {
    const where = this.buildWhere(filter);
    const [total, groups, avg] = await Promise.all([
      this.prisma.appraisalRecord.count({ where }),
      this.prisma.appraisalRecord.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      this.prisma.appraisalRecord.aggregate({
        where: { AND: [where, { status: 'APPROVED' }] },
        _avg: { totalScore: true },
      }),
    ]);
    return {
      total,
      byStatus: Object.fromEntries(groups.map((row) => [row.status, row._count._all])),
      avgScore: avg._avg.totalScore ? Number(avg._avg.totalScore) : 0,
    };
  }

  /** 新建：事务内生成编号 + 主表 + 明细 + 首条轨迹；编号冲突自动重试 */
  async create(
    data: RecordWriteData,
    event: EventWriteData,
  ): Promise<AppraisalRecordDetailRow> {
    const year = data.periodStart.getUTCFullYear();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const code = await this.nextCode(tx, year);
          return tx.appraisalRecord.create({
            data: {
              code,
              employeeId: data.employeeId,
              deptId: data.deptId,
              templateId: data.templateId,
              templateCode: data.templateCode,
              templateNameZh: data.templateNameZh,
              templateNameVi: data.templateNameVi,
              templateNameEn: data.templateNameEn,
              periodStart: data.periodStart,
              periodEnd: data.periodEnd,
              totalScore: data.totalScore,
              maxScore: data.maxScore,
              gradeLevel: data.gradeLevel,
              gradeNameZh: data.gradeNameZh,
              gradeNameVi: data.gradeNameVi,
              gradeNameEn: data.gradeNameEn,
              appraiserId: data.appraiserId,
              appraiserName: data.appraiserName,
              remark: data.remark,
              createdBy: event.actorId ?? null,
              updatedBy: event.actorId ?? null,
              scores: { create: data.scores.map((item) => ({ ...item })) },
              events: { create: { ...event } },
            },
            include: recordDetailInclude,
          });
        });
      } catch (error) {
        if (isUniqueViolation(error) && attempt < 4) continue;
        throw error;
      }
    }
    // 理论不可达：5 次都被并发抢占
    throw new BizException(ERRORS.SYS_CONFLICT, 'appraisal record code allocation failed');
  }

  /** 编辑草稿/驳回记录：整体覆盖明细，版本号不匹配返回 null */
  async update(
    id: string,
    version: number,
    data: RecordWriteData,
    event: EventWriteData,
  ): Promise<AppraisalRecordDetailRow | null> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.appraisalRecord.updateMany({
        where: { id, deletedAt: null, version },
        data: {
          employeeId: data.employeeId,
          deptId: data.deptId,
          templateId: data.templateId,
          templateCode: data.templateCode,
          templateNameZh: data.templateNameZh,
          templateNameVi: data.templateNameVi,
          templateNameEn: data.templateNameEn,
          periodStart: data.periodStart,
          periodEnd: data.periodEnd,
          totalScore: data.totalScore,
          maxScore: data.maxScore,
          gradeLevel: data.gradeLevel,
          gradeNameZh: data.gradeNameZh,
          gradeNameVi: data.gradeNameVi,
          gradeNameEn: data.gradeNameEn,
          remark: data.remark,
          updatedBy: event.actorId ?? null,
          version: { increment: 1 },
        },
      });
      if (result.count === 0) return null;

      await tx.appraisalScore.deleteMany({ where: { recordId: id } });
      if (data.scores.length > 0) {
        await tx.appraisalScore.createMany({
          data: data.scores.map((item) => ({ ...item, recordId: id })),
        });
      }
      await tx.appraisalEvent.create({ data: { recordId: id, ...event } });
      return tx.appraisalRecord.findUnique({ where: { id }, include: recordDetailInclude });
    });
  }

  /** 状态流转（提交/复核/申诉/撤回/处理/删除）：写主表字段 + 追加轨迹，版本号做乐观锁 */
  async transition(
    id: string,
    version: number,
    data: Prisma.AppraisalRecordUpdateManyMutationInput,
    event: EventWriteData,
  ): Promise<AppraisalRecordDetailRow | null> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.appraisalRecord.updateMany({
        where: { id, deletedAt: null, version },
        data: {
          ...data,
          updatedBy: event.actorId ?? null,
          version: { increment: 1 },
        },
      });
      if (result.count === 0) return null;
      await tx.appraisalEvent.create({ data: { recordId: id, ...event } });
      const detail = await tx.appraisalRecord.findUnique({ where: { id }, include: recordDetailInclude });
      // 复核通过（仅 APPROVE）才算「考核生效」，同事务写 appraisal.effective（M5-06）
      if (detail && event.type === 'APPROVE') {
        const approvedAt = detail.reviewedAt ?? new Date();
        await this.outbox.enqueue(tx, {
          eventType: 'appraisal.effective',
          aggregateId: detail.id,
          occurredAt: approvedAt,
          payload: {
            recordId: detail.id,
            code: detail.code,
            employeeId: detail.employeeId,
            employeeNo: detail.employee.employeeNo,
            employeeName: detail.employee.displayName,
            deptId: detail.deptId ?? detail.employee.deptId,
            deptName: detail.employee.dept.nameZh,
            templateId: detail.templateId,
            templateName: detail.templateNameZh,
            periodStart: detail.periodStart.toISOString().slice(0, 10),
            periodEnd: detail.periodEnd.toISOString().slice(0, 10),
            totalScore: Number(detail.totalScore),
            gradeName: detail.gradeNameZh,
            approvedAt: approvedAt.toISOString(),
          },
        });
      }
      return detail;
    });
  }

  /** 年度递增编号 AR-YYYY-0001；事务内执行，靠唯一索引兜底并发 */
  private async nextCode(tx: Prisma.TransactionClient, year: number): Promise<string> {
    const prefix = `AR-${year}-`;
    const last = await tx.appraisalRecord.findFirst({
      where: { code: { startsWith: prefix } },
      orderBy: { code: 'desc' },
      select: { code: true },
    });
    const seq = last ? Number(last.code.slice(prefix.length)) + 1 : 1;
    return `${prefix}${String(seq).padStart(4, '0')}`;
  }
}