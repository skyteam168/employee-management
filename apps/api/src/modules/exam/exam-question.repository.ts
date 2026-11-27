import { Injectable } from '@nestjs/common';
import { ExamQuestionDifficulty, ExamQuestionStatus, ExamQuestionType, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 列表投影：只取列表需要的列 + 子表条数，题干全文留给详情接口 */
export const questionListSelect = {
  id: true,
  code: true,
  type: true,
  contentZh: true,
  contentVi: true,
  contentEn: true,
  score: true,
  difficulty: true,
  status: true,
  version: true,
  updatedAt: true,
  knowledgePoints: {
    select: { knowledgePoint: { select: { id: true, code: true, nameZh: true, nameVi: true } } },
    orderBy: { knowledgePoint: { sortOrder: 'asc' } },
  },
  _count: { select: { options: true, rubrics: true } },
} satisfies Prisma.ExamQuestionSelect;

export const questionDetailInclude = {
  options: { orderBy: [{ sortOrder: 'asc' }, { optionKey: 'asc' }] },
  rubrics: { orderBy: [{ sortOrder: 'asc' }, { itemZh: 'asc' }] },
  knowledgePoints: {
    select: { knowledgePoint: { select: { id: true, code: true, nameZh: true, nameVi: true } } },
    orderBy: { knowledgePoint: { sortOrder: 'asc' } },
  },
  _count: { select: { options: true, rubrics: true } },
} satisfies Prisma.ExamQuestionInclude;

export type QuestionRow = Prisma.ExamQuestionGetPayload<{ select: typeof questionListSelect }>;
export type QuestionDetailRow = Prisma.ExamQuestionGetPayload<{
  include: typeof questionDetailInclude;
}>;

export interface QuestionFilter {
  keyword?: string;
  type?: ExamQuestionType;
  difficulty?: ExamQuestionDifficulty;
  status?: ExamQuestionStatus;
  knowledgePointId?: string;
}

/** 题库是全厂配置，不挂数据范围：where 只处理软删与业务筛选 */
function buildWhere(filter: QuestionFilter): Prisma.ExamQuestionWhereInput {
  const where: Prisma.ExamQuestionWhereInput = { deletedAt: null };
  if (filter.type) where.type = filter.type;
  if (filter.difficulty) where.difficulty = filter.difficulty;
  if (filter.status) where.status = filter.status;
  if (filter.knowledgePointId) {
    where.knowledgePoints = { some: { knowledgePointId: filter.knowledgePointId } };
  }
  if (filter.keyword) {
    const kw = filter.keyword;
    where.OR = [
      { code: { contains: kw } },
      { contentZh: { contains: kw } },
      { contentVi: { contains: kw } },
      { contentEn: { contains: kw } },
    ];
  }
  return where;
}

/** 写库用的标量字段（不含子表） */
export interface QuestionWriteData {
  code: string;
  type: ExamQuestionType;
  contentZh: string;
  contentVi: string;
  contentEn?: string | null;
  /** 题干配图 objectKey（M3-10） */
  imageKey?: string | null;
  /** 填空答案：按空顺序以 `|` 拼接入库 */
  fillAnswers?: string | null;
  answerZh?: string | null;
  answerVi?: string | null;
  analysisZh?: string | null;
  analysisVi?: string | null;
  score: number;
  remark?: string | null;
  /** 难度（M3-02） */
  difficulty: ExamQuestionDifficulty;
  /** 审核状态（M3-02，由 Service 按状态机写入） */
  status?: ExamQuestionStatus;
  reviewedBy?: string | null;
  reviewedAt?: Date | null;
  reviewRemark?: string | null;
  publishedAt?: Date | null;
}

export interface OptionWriteData {
  optionKey: string;
  textZh: string;
  textVi: string;
  textEn?: string | null;
  /** 选项配图 objectKey（M3-10） */
  imageKey?: string | null;
  isCorrect: boolean;
  sortOrder: number;
}

export interface RubricWriteData {
  itemZh: string;
  itemVi: string;
  itemEn?: string | null;
  maxScore: number;
  criteriaZh?: string | null;
  criteriaVi?: string | null;
  sortOrder: number;
}

export interface QuestionSummaryRaw {
  total: number;
  byType: Record<ExamQuestionType, number>;
  practical: number;
  rubricMismatch: number;
  avgScore: number;
  avgPracticalScore: number;
  /** M3-02 */
  pending: number;
  published: number;
  byDifficulty: Record<ExamQuestionDifficulty, number>;
}

const emptyByType = (): Record<ExamQuestionType, number> => ({
  SINGLE_CHOICE: 0,
  MULTIPLE_CHOICE: 0,
  TRUE_FALSE: 0,
  FILL_BLANK: 0,
  SHORT_ANSWER: 0,
  ANALYSIS: 0,
  PRACTICAL: 0,
});

@Injectable()
export class ExamQuestionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    filter: QuestionFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: QuestionRow[]; total: number }> {
    const where = buildWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.examQuestion.findMany({
        where,
        select: questionListSelect,
        orderBy: [{ updatedAt: 'desc' }, { code: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.examQuestion.count({ where }),
    ]);
    return { items, total };
  }

  /** 统计与列表同口径（同一个 where）：题型分布 + 实操评分表体检 */
  async summary(filter: QuestionFilter): Promise<QuestionSummaryRaw> {
    const where = buildWhere(filter);
    const [grouped, total, aggregate, statusGroups, difficultyGroups] = await this.prisma.$transaction([
      this.prisma.examQuestion.groupBy({
        by: ['type'],
        where,
        orderBy: { type: 'asc' },
        _count: { _all: true },
      }),
      this.prisma.examQuestion.count({ where }),
      this.prisma.examQuestion.aggregate({ where, _avg: { score: true } }),
      this.prisma.examQuestion.groupBy({
        by: ['status'],
        where,
        orderBy: { status: 'asc' },
        _count: { _all: true },
      }),
      this.prisma.examQuestion.groupBy({
        by: ['difficulty'],
        where,
        orderBy: { difficulty: 'asc' },
        _count: { _all: true },
      }),
    ]);

    // 题型筛锁定到非实操题型时，实操题集合应为空；不判空会导致均分/异常数跑出筛选范围
    const practicalRows: Array<{ score: unknown; rubrics: Array<{ maxScore: unknown }> }> =
      filter.type && filter.type !== ExamQuestionType.PRACTICAL
        ? []
        : await this.prisma.examQuestion.findMany({
            where: { ...where, type: ExamQuestionType.PRACTICAL },
            select: { score: true, rubrics: { select: { maxScore: true } } },
          });

    const byType = emptyByType();
    for (const row of grouped) {
      const count =
        row._count && typeof row._count === 'object' ? (row._count._all ?? 0) : 0;
      byType[row.type] = count;
    }

    // M3-02：难度分布与审核状态计数（与列表同一个 where）
    const byDifficulty: Record<ExamQuestionDifficulty, number> = { EASY: 0, MEDIUM: 0, HARD: 0 };
    for (const row of difficultyGroups) {
      const count =
        row._count && typeof row._count === 'object' ? (row._count._all ?? 0) : 0;
      byDifficulty[row.difficulty] = count;
    }
    let pending = 0;
    let published = 0;
    for (const row of statusGroups) {
      const count =
        row._count && typeof row._count === 'object' ? (row._count._all ?? 0) : 0;
      if (row.status === ExamQuestionStatus.PENDING) pending = count;
      if (row.status === ExamQuestionStatus.PUBLISHED) published = count;
    }

    // 评分表体检：分项合计与题目分值不符（两位小数比较，0.01 以内算相符）
    const rubricMismatch = practicalRows.filter((row) => {
      if (row.rubrics.length === 0) return true;
      const sum = row.rubrics.reduce((acc, item) => acc + Number(item.maxScore), 0);
      return Math.abs(sum - Number(row.score)) > 0.011;
    }).length;

    const avg = aggregate._avg.score ? Number(aggregate._avg.score) : 0;
    // 实操题均分：只取题型为实操的题目，供指标卡副标题使用（避免与全库均分重复）
    const practicalAvg = practicalRows.length
      ? practicalRows.reduce((acc, row) => acc + Number(row.score), 0) / practicalRows.length
      : 0;
    return {
      total,
      byType,
      practical: byType.PRACTICAL,
      rubricMismatch,
      avgScore: Number(avg.toFixed(2)),
      avgPracticalScore: Number(practicalAvg.toFixed(2)),
      pending,
      published,
      byDifficulty,
    };
  }

  findDetail(id: string): Promise<QuestionDetailRow | null> {
    return this.prisma.examQuestion.findFirst({
      where: { id, deletedAt: null },
      include: questionDetailInclude,
    });
  }

  /** 轻量投影：状态流转与存在性判断只取必要字段（M3-02 增状态与中越题干） */
  findBrief(id: string): Promise<{
    id: string;
    version: number;
    status: ExamQuestionStatus;
    contentZh: string;
    contentVi: string;
    reviewRemark: string | null;
    publishedAt: Date | null;
  } | null> {
    return this.prisma.examQuestion.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        version: true,
        status: true,
        contentZh: true,
        contentVi: true,
        reviewRemark: true,
        publishedAt: true,
      },
    });
  }

  /** 编号唯一性检查（含已软删的记录，避免同编号复活冲突） */
  async codeExists(code: string, excludeId?: string): Promise<boolean> {
    const count = await this.prisma.examQuestion.count({
      where: { code, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    return count > 0;
  }

  /** 新建：主表 + 选项 + 评分表 + 知识点关联一次事务写入，返回新题目 id */
  async create(
    data: QuestionWriteData,
    options: OptionWriteData[],
    rubrics: RubricWriteData[],
    knowledgePointIds: string[],
    actorId: string,
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.examQuestion.create({
        data: { ...data, createdBy: actorId, updatedBy: actorId },
        select: { id: true },
      });
      if (options.length > 0) {
        await tx.examQuestionOption.createMany({
          data: options.map((item) => ({ ...item, questionId: question.id })),
        });
      }
      if (rubrics.length > 0) {
        await tx.examQuestionRubric.createMany({
          data: rubrics.map((item) => ({ ...item, questionId: question.id })),
        });
      }
      if (knowledgePointIds.length > 0) {
        await tx.examQuestionKnowledgePoint.createMany({
          data: knowledgePointIds.map((knowledgePointId) => ({
            questionId: question.id,
            knowledgePointId,
          })),
        });
      }
      return question.id;
    });
  }

  /**
   * 整体更新（乐观锁）：版本不匹配或已删除返回 0，由 Service 抛 409。
   * 子表「先清后建」，与考核模板维护方式一致，避免逐条 diff。
   */
  async update(
    id: string,
    version: number,
    data: QuestionWriteData,
    options: OptionWriteData[],
    rubrics: RubricWriteData[],
    knowledgePointIds: string[],
    actorId: string,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.examQuestion.updateMany({
        where: { id, version, deletedAt: null },
        data: { ...data, updatedBy: actorId, version: { increment: 1 } },
      });
      if (result.count === 0) return 0;
      await tx.examQuestionOption.deleteMany({ where: { questionId: id } });
      await tx.examQuestionRubric.deleteMany({ where: { questionId: id } });
      if (options.length > 0) {
        await tx.examQuestionOption.createMany({
          data: options.map((item) => ({ ...item, questionId: id })),
        });
      }
      if (rubrics.length > 0) {
        await tx.examQuestionRubric.createMany({
          data: rubrics.map((item) => ({ ...item, questionId: id })),
        });
      }
      await tx.examQuestionKnowledgePoint.deleteMany({ where: { questionId: id } });
      if (knowledgePointIds.length > 0) {
        await tx.examQuestionKnowledgePoint.createMany({
          data: knowledgePointIds.map((knowledgePointId) => ({ questionId: id, knowledgePointId })),
        });
      }
      return result.count;
    });
  }

  /** 状态流转（M3-02）：乐观锁 + 只改状态与审核轨迹列，不动题干与子表 */
  async updateStatus(
    id: string,
    version: number,
    data: Prisma.ExamQuestionUpdateManyMutationInput,
    actorId: string,
  ): Promise<number> {
    const result = await this.prisma.examQuestion.updateMany({
      where: { id, version, deletedAt: null },
      data: { ...data, updatedBy: actorId, version: { increment: 1 } },
    });
    return result.count;
  }

  /** 软删除（乐观锁） */
  async softDelete(id: string, version: number, actorId: string): Promise<number> {
    const result = await this.prisma.examQuestion.updateMany({
      where: { id, version, deletedAt: null },
      data: { deletedAt: new Date(), updatedBy: actorId, version: { increment: 1 } },
    });
    return result.count;
  }
}