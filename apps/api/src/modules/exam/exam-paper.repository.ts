import { Injectable } from '@nestjs/common';
import { ExamPaperMode, ExamPaperStatus, ExamQuestionDifficulty, ExamQuestionType, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 列表投影：题目数用 _count，题干留给详情 */
export const paperListSelect = {
  id: true,
  code: true,
  titleZh: true,
  titleVi: true,
  titleEn: true,
  mode: true,
  status: true,
  totalScore: true,
  passScore: true,
  durationMinutes: true,
  version: true,
  publishedAt: true,
  updatedAt: true,
  _count: { select: { questions: true } },
} satisfies Prisma.ExamPaperSelect;

/** 详情：卷内题目带题库默认分值与题干摘要，随机规则带知识点名称 */
export const paperDetailInclude = {
  questions: {
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      questionId: true,
      score: true,
      sortOrder: true,
      question: {
        select: {
          code: true,
          type: true,
          difficulty: true,
          contentZh: true,
          contentVi: true,
          contentEn: true,
          score: true,
          deletedAt: true,
          status: true,
        },
      },
    },
  },
  rules: {
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      type: true,
      difficulty: true,
      knowledgePointId: true,
      count: true,
      score: true,
      sortOrder: true,
      knowledgePoint: { select: { nameZh: true } },
    },
  },
} satisfies Prisma.ExamPaperInclude;

export type PaperRow = Prisma.ExamPaperGetPayload<{ select: typeof paperListSelect }>;
export type PaperDetailRow = Prisma.ExamPaperGetPayload<{ include: typeof paperDetailInclude }>;

export interface PaperFilter {
  keyword?: string;
  mode?: ExamPaperMode;
  status?: ExamPaperStatus;
}

export interface PaperWriteData {
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn?: string | null;
  remark?: string | null;
  mode: ExamPaperMode;
  totalScore: number;
  passScore: number;
  durationMinutes: number;
}

export interface PaperQuestionWriteData {
  questionId: string;
  score: number;
  sortOrder: number;
}

export interface PaperRuleWriteData {
  type?: ExamQuestionType | null;
  difficulty?: ExamQuestionDifficulty | null;
  knowledgePointId?: string | null;
  count: number;
  score: number;
  sortOrder: number;
}

/** 随机抽题的候选池行（只取判定与展示需要的列） */
export interface PublishedQuestionRow {
  id: string;
  code: string;
  type: ExamQuestionType;
  difficulty: ExamQuestionDifficulty;
  contentZh: string;
  contentVi: string;
  contentEn: string | null;
  score: Prisma.Decimal;
  knowledgePointIds: string[];
}

/** 试卷为全厂配置，不挂数据范围：where 只处理软删与业务筛选 */
function buildWhere(filter: PaperFilter): Prisma.ExamPaperWhereInput {
  const where: Prisma.ExamPaperWhereInput = { deletedAt: null };
  if (filter.mode) where.mode = filter.mode;
  if (filter.status) where.status = filter.status;
  if (filter.keyword) {
    where.OR = [
      { code: { contains: filter.keyword } },
      { titleZh: { contains: filter.keyword } },
      { titleVi: { contains: filter.keyword } },
      { titleEn: { contains: filter.keyword } },
    ];
  }
  return where;
}

@Injectable()
export class ExamPaperRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(filter: PaperFilter, skip: number, take: number): Promise<[PaperRow[], number]> {
    const where = buildWhere(filter);
    return this.prisma.$transaction([
      this.prisma.examPaper.findMany({
        where,
        select: paperListSelect,
        orderBy: [{ updatedAt: 'desc' }, { code: 'asc' }],
        skip,
        take,
      }),
      this.prisma.examPaper.count({ where }),
    ]);
  }

  async summary(filter: PaperFilter) {
    const where = buildWhere(filter);
    const [total, draft, published, manual, random, agg] = await this.prisma.$transaction([
      this.prisma.examPaper.count({ where }),
      this.prisma.examPaper.count({ where: { ...where, status: 'DRAFT' } }),
      this.prisma.examPaper.count({ where: { ...where, status: 'PUBLISHED' } }),
      this.prisma.examPaper.count({ where: { ...where, mode: 'MANUAL' } }),
      this.prisma.examPaper.count({ where: { ...where, mode: 'RANDOM' } }),
      this.prisma.examPaper.aggregate({
        where,
        _avg: { totalScore: true, passScore: true },
      }),
    ]);
    return { total, draft, published, manual, random, avg: agg._avg };
  }

  findById(id: string) {
    return this.prisma.examPaper.findFirst({ where: { id, deletedAt: null } });
  }

  findDetail(id: string): Promise<PaperDetailRow | null> {
    return this.prisma.examPaper.findFirst({
      where: { id, deletedAt: null },
      include: paperDetailInclude,
    });
  }

  /** 下一个试卷编号：P-年份-四位序号（当年最大号 +1） */
  async nextCode(): Promise<string> {
    const prefix = `P-${new Date().getFullYear()}-`;
    const row = await this.prisma.examPaper.findFirst({
      where: { code: { startsWith: prefix } },
      orderBy: { code: 'desc' },
      select: { code: true },
    });
    const seq = row ? Number(row.code.slice(prefix.length)) + 1 : 1;
    return `${prefix}${String(Number.isFinite(seq) ? seq : 1).padStart(4, '0')}`;
  }

  async codeExists(code: string, excludeId?: string): Promise<boolean> {
    const row = await this.prisma.examPaper.findFirst({
      where: { code, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    return Boolean(row);
  }

  /** 已发布题目的候选池（随机抽题在服务层按规则过滤与打散） */
  async publishedQuestionPool(): Promise<PublishedQuestionRow[]> {
    const rows = await this.prisma.examQuestion.findMany({
      where: { deletedAt: null, status: 'PUBLISHED' },
      select: {
        id: true,
        code: true,
        type: true,
        difficulty: true,
        contentZh: true,
        contentVi: true,
        contentEn: true,
        score: true,
        knowledgePoints: { select: { knowledgePointId: true } },
      },
      orderBy: { code: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      type: row.type,
      difficulty: row.difficulty,
      contentZh: row.contentZh,
      contentVi: row.contentVi,
      contentEn: row.contentEn,
      score: row.score,
      knowledgePointIds: row.knowledgePoints.map((k) => k.knowledgePointId),
    }));
  }

  /** 校验入卷题目的可用性并带出题库数据（不存在/软删/未发布都返回给服务层判错） */
  async questionsForCompose(ids: string[]) {
    const rows = await this.prisma.examQuestion.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        code: true,
        type: true,
        difficulty: true,
        contentZh: true,
        contentVi: true,
        contentEn: true,
        score: true,
        status: true,
        deletedAt: true,
      },
    });
    return rows;
  }

  /** 校验随机规则里的知识点是否存在且启用 */
  async activeKnowledgePointIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.examKnowledgePoint.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, enabled: true },
    });
    return new Set(rows.filter((r) => r.enabled).map((r) => r.id));
  }

  /** 新建：题目与规则随卷一次写入 */
  create(
    data: PaperWriteData,
    questions: PaperQuestionWriteData[],
    rules: PaperRuleWriteData[],
    userId: string | null,
  ) {
    return this.prisma.examPaper.create({
      data: {
        ...data,
        totalScore: new Prisma.Decimal(data.totalScore.toFixed(2)),
        passScore: new Prisma.Decimal(data.passScore.toFixed(2)),
        createdBy: userId,
        updatedBy: userId,
        questions: {
          create: questions.map((q) => ({
            questionId: q.questionId,
            score: new Prisma.Decimal(q.score.toFixed(2)),
            sortOrder: q.sortOrder,
          })),
        },
        rules: {
          create: rules.map((r) => ({
            type: r.type ?? null,
            difficulty: r.difficulty ?? null,
            knowledgePointId: r.knowledgePointId ?? null,
            count: r.count,
            score: new Prisma.Decimal(r.score.toFixed(2)),
            sortOrder: r.sortOrder,
          })),
        },
      },
      include: paperDetailInclude,
    });
  }

  /** 整体覆盖式更新：版本号命中才改，题目与规则先清后建 */
  async replace(
    id: string,
    version: number,
    data: PaperWriteData,
    questions: PaperQuestionWriteData[],
    rules: PaperRuleWriteData[],
    userId: string | null,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // 先抢版本号：不命中直接返回，避免改到别人的新版本
      const updated = await tx.examPaper.updateMany({
        where: { id, version, deletedAt: null, status: 'DRAFT' },
        data: {
          ...data,
          totalScore: new Prisma.Decimal(data.totalScore.toFixed(2)),
          passScore: new Prisma.Decimal(data.passScore.toFixed(2)),
          updatedBy: userId,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) return false;

      await tx.examPaperQuestion.deleteMany({ where: { paperId: id } });
      await tx.examPaperRule.deleteMany({ where: { paperId: id } });
      await tx.examPaperQuestion.createMany({
        data: questions.map((q) => ({
          paperId: id,
          questionId: q.questionId,
          score: new Prisma.Decimal(q.score.toFixed(2)),
          sortOrder: q.sortOrder,
        })),
      });
      await tx.examPaperRule.createMany({
        data: rules.map((r) => ({
          paperId: id,
          type: r.type ?? null,
          difficulty: r.difficulty ?? null,
          knowledgePointId: r.knowledgePointId ?? null,
          count: r.count,
          score: new Prisma.Decimal(r.score.toFixed(2)),
          sortOrder: r.sortOrder,
        })),
      });
      return true;
    });
  }

  /** 状态流转（发布 / 撤回），带版本号 */
  async setStatus(
    id: string,
    version: number,
    from: ExamPaperStatus[],
    to: ExamPaperStatus,
    userId: string | null,
  ): Promise<boolean> {
    const res = await this.prisma.examPaper.updateMany({
      where: { id, version, deletedAt: null, status: { in: from } },
      data: {
        status: to,
        publishedAt: to === 'PUBLISHED' ? new Date() : null,
        updatedBy: userId,
        version: { increment: 1 },
      },
    });
    return res.count === 1;
  }

  /** 软删（仅草稿），带版本号 */
  async softDelete(id: string, version: number, userId: string | null): Promise<boolean> {
    const res = await this.prisma.examPaper.updateMany({
      where: { id, version, deletedAt: null, status: 'DRAFT' },
      data: { deletedAt: new Date(), updatedBy: userId, version: { increment: 1 } },
    });
    return res.count === 1;
  }
}