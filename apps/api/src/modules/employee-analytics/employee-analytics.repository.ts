import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * 排名/成长曲线取数过滤条件（区间与数据范围由 service 组装，repository 只拼 where）。
 * 口径见 `docs/M4-03车间班组排名与个人成长曲线设计方案.md` §3。
 */
export interface EmployeeAnalyticsFilter {
  /** 发布时间起（含） */
  from: Date;
  /** 发布时间止（含当日 23:59:59.999） */
  to: Date;
  /** 任务可见范围（与 M3-04 / M4-01 / M4-02 同口径），不传 = 全厂（考核均分不涉任务范围） */
  scopeWhere?: Prisma.ExamTaskWhereInput | null;
  /** 员工部门子树 id 集合；undefined = 不按部门筛；空数组 = 没有任何可访问组织 */
  deptIds?: string[];
  /** 仅取某个员工（成长曲线用） */
  employeeId?: string;
  /** 取某个车间 / 班组下的员工（钻取用） */
  workshopId?: string;
  teamId?: string;
}

/** 一条「已发布且已判分」的成绩（不含逐题明细，排名只需分值） */
export interface RankingAttemptRow {
  id: string;
  taskId: string;
  employeeId: string;
  attemptNo: number;
  score: Prisma.Decimal | null;
  passed: boolean | null;
  publishedAt: Date | null;
  paper: { totalScore: Prisma.Decimal };
  task: {
    id: string;
    code: string;
    titleZh: string;
    titleVi: string;
    titleEn: string | null;
    endAt: Date;
  };
  employee: {
    employeeNo: string;
    displayName: string;
    employmentStatus: string;
    workshopId: string | null;
    teamId: string | null;
  };
}

/** 区间内某场考试的应考人（参与率分母用） */
export interface RankingParticipantRow {
  taskId: string;
  employeeId: string;
  employee: { workshopId: string | null; teamId: string | null };
}

/** 已生效的考核记录（车间/班组考核均分辅助列） */
export interface RankingAppraisalRow {
  employeeId: string;
  totalScore: Prisma.Decimal;
  maxScore: Prisma.Decimal;
  employee: { workshopId: string | null; teamId: string | null };
}

/** 成长曲线目标员工（只需展示字段，不含任何敏感信息） */
export interface GrowthEmployeeRow {
  id: string;
  employeeNo: string;
  displayName: string;
  employmentStatus: string;
  deptId: string;
  workshopId: string | null;
  teamId: string | null;
}

/** 考核均分只统计已生效记录：已通过（含申诉中），草稿与驳回不计 */
const EFFECTIVE_APPRAISAL: Prisma.EnumAppraisalRecordStatusFilter = { in: ['APPROVED', 'APPEALING'] };

/**
 * 人员分析取数（M4-03）。只读，不新增表。
 * - 成绩样本：`exam_attempt.publishedAt` 非空 + `gradingStatus = GRADED`（与 M4-01/02 同口径）；
 * - 组织归属：员工当前主档 `workshopId / teamId`，不取考试时快照；
 * - 任务可见范围：`examTaskScopeWhere()`，不可见任务不计入。
 */
@Injectable()
export class EmployeeAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 员工维度筛选（部门子树 / 单个员工 / 车间 / 班组） */
  private employeeWhere(filter: EmployeeAnalyticsFilter): Prisma.EmployeeWhereInput {
    const where: Prisma.EmployeeWhereInput = { deletedAt: null };
    if (filter.deptIds) where.deptId = { in: filter.deptIds };
    if (filter.employeeId) where.id = filter.employeeId;
    if (filter.workshopId) where.workshopId = filter.workshopId;
    if (filter.teamId) where.teamId = filter.teamId;
    return where;
  }

  /** 区间内已发布且已判分的成绩（未按人/任务去重，去重口径在 service） */
  async findPublishedAttempts(filter: EmployeeAnalyticsFilter): Promise<RankingAttemptRow[]> {
    return this.prisma.examAttempt.findMany({
      where: {
        publishedAt: { gte: filter.from, lte: filter.to },
        gradingStatus: 'GRADED',
        employee: { is: this.employeeWhere(filter) },
        ...(filter.scopeWhere ? { task: filter.scopeWhere } : {}),
      },
      select: {
        id: true,
        taskId: true,
        employeeId: true,
        attemptNo: true,
        score: true,
        passed: true,
        publishedAt: true,
        paper: { select: { totalScore: true } },
        task: { select: { id: true, code: true, titleZh: true, titleVi: true, titleEn: true, endAt: true } },
        employee: {
          select: {
            employeeNo: true,
            displayName: true,
            employmentStatus: true,
            workshopId: true,
            teamId: true,
          },
        },
      },
      // 同人同任务取最新一次：按发布时间倒序、重考轮次倒序，service 取首条
      orderBy: [{ publishedAt: 'desc' }, { attemptNo: 'desc' }],
    });
  }

  /** 区间内任务的应考人（参与率分母）；离职不计入分母 */
  async findParticipants(filter: EmployeeAnalyticsFilter): Promise<RankingParticipantRow[]> {
    return this.prisma.examTaskParticipant.findMany({
      where: {
        task: {
          endAt: { gte: filter.from, lte: filter.to },
          ...(filter.scopeWhere ?? {}),
        },
        employee: {
          is: { ...this.employeeWhere(filter), employmentStatus: { not: 'RESIGNED' } },
        },
      },
      select: {
        taskId: true,
        employeeId: true,
        employee: { select: { workshopId: true, teamId: true } },
      },
    });
  }

  /** 区间内已生效的考核记录（periodEnd 落在区间内） */
  async findAppraisals(filter: EmployeeAnalyticsFilter): Promise<RankingAppraisalRow[]> {
    return this.prisma.appraisalRecord.findMany({
      where: {
        periodEnd: { gte: filter.from, lte: filter.to },
        deletedAt: null,
        status: EFFECTIVE_APPRAISAL,
        employee: {
          is: { ...this.employeeWhere(filter), employmentStatus: { not: 'RESIGNED' } },
        },
      },
      select: {
        employeeId: true,
        totalScore: true,
        maxScore: true,
        employee: { select: { workshopId: true, teamId: true } },
      },
    });
  }

  /** 目标员工：不存在与不在数据范围内统一返回 null（service 转 4054，避免探测） */
  async findEmployee(employeeId: string, deptIds?: string[]): Promise<GrowthEmployeeRow | null> {
    return this.prisma.employee.findFirst({
      where: {
        id: employeeId,
        deletedAt: null,
        ...(deptIds ? { deptId: { in: deptIds } } : {}),
      },
      select: {
        id: true,
        employeeNo: true,
        displayName: true,
        employmentStatus: true,
        deptId: true,
        workshopId: true,
        teamId: true,
      },
    });
  }
}