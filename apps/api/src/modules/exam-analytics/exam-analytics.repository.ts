import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 热力图取数过滤条件（口径由 service 组装，repository 只拼 where） */
export interface HeatmapFilter {
  from: Date;
  to: Date;
  scopeWhere: Prisma.ExamTaskWhereInput | null;
  taskId?: string;
  /** 部门子树（已展开），不传表示不限制 */
  deptIds?: string[];
  /** 仅本人范围时限定单个员工 */
  employeeId?: string;
  positionId?: string;
}

/** 一条「已发布且已判分」的成绩（含逐题明细） */
export interface HeatmapAttemptRow {
  id: string;
  taskId: string;
  paperId: string;
  employeeId: string;
  attemptNo: number;
  publishedAt: Date | null;
  employee: {
    employeeNo: string;
    deptId: string | null;
    dept: { id: string; nameZh: string; nameVi: string; nameEn: string | null } | null;
  };
  task: { id: string; code: string; titleZh: string; titleVi: string; titleEn: string | null };
  answers: {
    paperQuestionId: string;
    questionId: string;
    score: Prisma.Decimal | null;
  }[];
}

/** 逐题维度：题位分值 + 题型 / 难度 / 知识点标签 */
export interface HeatmapQuestionMeta {
  id: string;
  type: string;
  difficulty: string;
  knowledgePointIds: string[];
}

export interface HeatmapPaperQuestionMeta {
  id: string;
  score: Prisma.Decimal;
}

export interface HeatmapKnowledgePointRow {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string | null;
  sortOrder: number | null;
}

/**
 * 知识点热力图取数（M4-02）。只读、不新增表。
 * 任务可见范围与 M4-01 / M3-04 同口径（`examTaskScopeWhere`）。
 */
@Injectable()
export class ExamAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 员工维度筛选（部门子树 / 仅本人 / 岗位） */
  private employeeWhere(filter: HeatmapFilter): Prisma.EmployeeWhereInput {
    const where: Prisma.EmployeeWhereInput = { deletedAt: null };
    if (filter.deptIds) where.deptId = { in: filter.deptIds };
    if (filter.employeeId) where.id = filter.employeeId;
    if (filter.positionId) where.positionId = filter.positionId;
    return where;
  }

  /**
   * 指定任务是否存在且落在数据范围内（越权与不存在一律 false，避免探测）。
   * 口径与 `examTaskScopeWhere` 一致：不存在 / 已删除 / 不在可见范围 → false。
   */
  async existsVisibleTask(
    taskId: string,
    scopeWhere: Prisma.ExamTaskWhereInput | null,
  ): Promise<boolean> {
    const and: Prisma.ExamTaskWhereInput[] = [{ id: taskId }];
    if (scopeWhere) and.push(scopeWhere);
    const row = await this.prisma.examTask.findFirst({
      where: { AND: and, deletedAt: null },
      select: { id: true },
    });
    return Boolean(row);
  }

  /**
   * 样本集合：区间内有发布时间的已判分成绩。
   * 同人同任务多轮作答的去重留给 service（按 publishedAt desc, attemptNo desc 取最新一条）。
   */
  findAttemptRows(filter: HeatmapFilter): Promise<HeatmapAttemptRow[]> {
    const taskWhere: Prisma.ExamTaskWhereInput = { deletedAt: null };
    const and: Prisma.ExamTaskWhereInput[] = [];
    if (filter.scopeWhere) and.push(filter.scopeWhere);
    if (filter.taskId) and.push({ id: filter.taskId });
    if (and.length > 0) taskWhere.AND = and;

    return this.prisma.examAttempt.findMany({
      where: {
        gradingStatus: 'GRADED',
        publishedAt: { gte: filter.from, lte: filter.to },
        task: taskWhere,
        employee: this.employeeWhere(filter),
      },
      select: {
        id: true,
        taskId: true,
        paperId: true,
        employeeId: true,
        attemptNo: true,
        publishedAt: true,
        employee: {
          select: {
            employeeNo: true,
            deptId: true,
            dept: { select: { id: true, nameZh: true, nameVi: true, nameEn: true } },
          },
        },
        task: { select: { id: true, code: true, titleZh: true, titleVi: true, titleEn: true } },
        answers: { select: { paperQuestionId: true, questionId: true, score: true } },
      },
      orderBy: [{ publishedAt: 'desc' }, { attemptNo: 'desc' }],
    });
  }

  /** 题位分值：只取样本涉及试卷的题位 */
  async findPaperQuestions(paperIds: string[]): Promise<HeatmapPaperQuestionMeta[]> {
    if (paperIds.length === 0) return [];
    const rows = await this.prisma.examPaperQuestion.findMany({
      where: { paperId: { in: paperIds } },
      select: { id: true, score: true },
    });
    return rows.map((row) => ({ id: row.id, score: row.score }));
  }

  /** 题目元数据：题型 / 难度 / 知识点标签（一题多标签全部返回） */
  async findQuestionMeta(questionIds: string[]): Promise<HeatmapQuestionMeta[]> {
    if (questionIds.length === 0) return [];
    const rows = await this.prisma.examQuestion.findMany({
      where: { id: { in: questionIds } },
      select: {
        id: true,
        type: true,
        difficulty: true,
        knowledgePoints: { select: { knowledgePointId: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      difficulty: row.difficulty,
      knowledgePointIds: row.knowledgePoints.map((k) => k.knowledgePointId),
    }));
  }

  /** 参与统计的知识点：启用且未删除，按排序号 */
  findKnowledgePoints(): Promise<HeatmapKnowledgePointRow[]> {
    return this.prisma.examKnowledgePoint.findMany({
      where: { enabled: true, deletedAt: null },
      select: { id: true, code: true, nameZh: true, nameVi: true, nameEn: true, sortOrder: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
  }

  /** 题库可用题目数 / 带标签题目数（KPI 用） */
  async countQuestions(): Promise<{ questionCount: number; taggedQuestionCount: number }> {
    const [questionCount, taggedQuestionCount] = await Promise.all([
      this.prisma.examQuestion.count({ where: { deletedAt: null } }),
      this.prisma.examQuestion.count({ where: { deletedAt: null, knowledgePoints: { some: {} } } }),
    ]);
    return { questionCount, taggedQuestionCount };
  }
}