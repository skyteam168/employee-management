import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 员工投影：统计与导出都要显示工号 / 姓名 / 部门 / 岗位（不含任何敏感字段） */
export const resultEmployeeSelect = {
  id: true,
  employeeNo: true,
  displayName: true,
  positionName: true,
  deptId: true,
  dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
} satisfies Prisma.EmployeeSelect;

/** 成绩统计筛选条件（service 计算好区间与范围后传入；时间口径见方案 §3.2） */
export interface ExamResultFilter {
  /** 发布时间起（含） */
  from: Date;
  /** 发布时间止（含当日 23:59:59.999） */
  to: Date;
  /** 任务可见范围（与 M3-04/M3-05 一致），null = 全厂 */
  scopeWhere: Prisma.ExamTaskWhereInput | null;
  taskId?: string;
  /** 部门子树 id 集合；undefined = 不按部门筛；空数组 = 没有任何可访问组织 */
  deptIds?: string[];
  /** 数据范围仅本人时的员工 id（scope.deptIds 为空且非全厂） */
  employeeId?: string;
  positionId?: string;
}

export interface ResultTaskRow {
  id: string;
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn: string | null;
  paper: { code: string; totalScore: Prisma.Decimal; passScore: Prisma.Decimal };
}

export interface ResultParticipantRow {
  taskId: string;
  employeeId: string;
}

export interface ResultAttemptRow {
  id: string;
  taskId: string;
  employeeId: string;
  attemptNo: number;
  score: Prisma.Decimal | null;
  passed: boolean | null;
  submittedAt: Date | null;
  publishedAt: Date | null;
  switchCount: number;
  employee: {
    employeeNo: string;
    displayName: string;
    positionName: string | null;
    dept: { nameZh: string; nameVi: string; nameEn: string | null } | null;
  };
  task: { id: string; code: string; titleZh: string; titleVi: string; titleEn: string | null };
  paper: { code: string; totalScore: Prisma.Decimal; passScore: Prisma.Decimal };
}

/**
 * 成绩统计取数（M4-01）。只读，不新增表。
 * 时间区间一律按 `exam_attempt.publishedAt`；参考率另需交卷记录（含未发布）。
 */
@Injectable()
export class ExamResultRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 员工维度筛选（部门子树 / 岗位），返回 null 表示不限制 */
  private employeeWhere(filter: ExamResultFilter): Prisma.EmployeeWhereInput | null {
    const where: Prisma.EmployeeWhereInput = {};
    if (filter.deptIds) where.deptId = { in: filter.deptIds };
    if (filter.employeeId) where.id = filter.employeeId;
    if (filter.positionId) where.positionId = filter.positionId;
    return Object.keys(where).length > 0 ? where : null;
  }

  /**
   * 统计用任务集合：已下发（PUBLISHED / CLOSED）且满足
   * ①区间内有结束的考试，或 ②区间内有已发布成绩。
   * 草稿任务不可作答，不参与统计。
   */
  taskWhere(filter: ExamResultFilter): Prisma.ExamTaskWhereInput {
    const and: Prisma.ExamTaskWhereInput[] = [
      { deletedAt: null },
      { status: { in: ['PUBLISHED', 'CLOSED'] } },
      {
        OR: [
          { endAt: { gte: filter.from, lte: filter.to } },
          { attempts: { some: { publishedAt: { gte: filter.from, lte: filter.to } } } },
        ],
      },
    ];
    if (filter.scopeWhere) and.push(filter.scopeWhere);
    if (filter.taskId) and.push({ id: filter.taskId });
    return { AND: and };
  }

  findTasks(filter: ExamResultFilter): Promise<ResultTaskRow[]> {
    return this.prisma.examTask.findMany({
      where: this.taskWhere(filter),
      select: {
        id: true,
        code: true,
        titleZh: true,
        titleVi: true,
        titleEn: true,
        paper: { select: { code: true, totalScore: true, passScore: true } },
      },
      orderBy: { startAt: 'desc' },
    });
  }

  /** 参与人快照（应考名单） */
  async findParticipants(taskIds: string[], filter: ExamResultFilter): Promise<ResultParticipantRow[]> {
    if (taskIds.length === 0) return [];
    const employee = this.employeeWhere(filter);
    return this.prisma.examTaskParticipant.findMany({
      where: { taskId: { in: taskIds }, ...(employee ? { employee } : {}) },
      select: { taskId: true, employeeId: true },
    });
  }

  /** 区间内交卷记录（含未发布）：参考率、待发布提示、作答人次 */
  findSubmittedAttempts(taskIds: string[], filter: ExamResultFilter) {
    if (taskIds.length === 0) return Promise.resolve([]);
    const employee = this.employeeWhere(filter);
    return this.prisma.examAttempt.findMany({
      where: {
        taskId: { in: taskIds },
        status: { in: ['SUBMITTED', 'EXPIRED'] },
        submittedAt: { not: null },
        ...(employee ? { employee } : {}),
      },
      select: {
        id: true,
        taskId: true,
        employeeId: true,
        attemptNo: true,
        score: true,
        passed: true,
        submittedAt: true,
        publishedAt: true,
        switchCount: true,
        employee: { select: resultEmployeeSelect },
        task: { select: { id: true, code: true, titleZh: true, titleVi: true, titleEn: true } },
        paper: { select: { code: true, totalScore: true, passScore: true } },
      },
    });
  }

  /** 区间内已发布成绩明细（发布时间落在 [from, to]） */
  findPublishedAttempts(taskIds: string[], filter: ExamResultFilter): Promise<ResultAttemptRow[]> {
    if (taskIds.length === 0) return Promise.resolve([]);
    const employee = this.employeeWhere(filter);
    return this.prisma.examAttempt.findMany({
      where: {
        taskId: { in: taskIds },
        publishedAt: { gte: filter.from, lte: filter.to },
        ...(employee ? { employee } : {}),
      },
      select: {
        id: true,
        taskId: true,
        employeeId: true,
        attemptNo: true,
        score: true,
        passed: true,
        submittedAt: true,
        publishedAt: true,
        switchCount: true,
        employee: { select: resultEmployeeSelect },
        task: { select: { id: true, code: true, titleZh: true, titleVi: true, titleEn: true } },
        paper: { select: { code: true, totalScore: true, passScore: true } },
      },
      orderBy: [{ publishedAt: 'desc' }, { attemptNo: 'desc' }],
    });
  }
}