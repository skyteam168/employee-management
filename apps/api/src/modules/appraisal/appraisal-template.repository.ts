import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 列表口径：只算未删除的指标/区间条数，避免列表接口把明细全带出来 */
export const templateListInclude = {
  _count: { select: { indicators: true, grades: true } },
} satisfies Prisma.AppraisalTemplateInclude;

export const templateDetailInclude = {
  indicators: { orderBy: [{ sortOrder: 'asc' }, { nameZh: 'asc' }] },
  grades: { orderBy: [{ sortOrder: 'asc' }, { minScore: 'desc' }] },
  _count: { select: { indicators: true, grades: true } },
} satisfies Prisma.AppraisalTemplateInclude;

export type TemplateRow = Prisma.AppraisalTemplateGetPayload<{ include: typeof templateListInclude }>;
export type TemplateDetailRow = Prisma.AppraisalTemplateGetPayload<{
  include: typeof templateDetailInclude;
}>;
export type IndicatorRow = Prisma.AppraisalTemplateIndicatorGetPayload<object>;
export type GradeRow = Prisma.AppraisalTemplateGradeGetPayload<object>;

export interface TemplateFilter {
  keyword?: string;
  status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
}

/** 模板是全厂配置，不挂数据范围：where 只处理软删与业务筛选 */
function buildWhere(filter: TemplateFilter): Prisma.AppraisalTemplateWhereInput {
  const where: Prisma.AppraisalTemplateWhereInput = { deletedAt: null };
  if (filter.status) where.status = filter.status;
  if (filter.keyword) {
    const kw = filter.keyword;
    where.OR = [
      { code: { contains: kw } },
      { nameZh: { contains: kw } },
      { nameVi: { contains: kw } },
      { nameEn: { contains: kw } },
    ];
  }
  return where;
}

/** 写库用的标量字段（不含子表） */
export interface TemplateWriteData {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  descZh?: string | null;
  descVi?: string | null;
  descEn?: string | null;
  maxScore: number;
  totalWeight: number;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  remark?: string | null;
}

export interface IndicatorWriteData {
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  weight: number;
  maxScore: number;
  sortOrder: number;
  remark?: string | null;
}

export interface GradeWriteData {
  level: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  minScore: number;
  maxScore: number;
  sortOrder: number;
}

@Injectable()
export class AppraisalTemplateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    filter: TemplateFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: TemplateRow[]; total: number }> {
    const where = buildWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.appraisalTemplate.findMany({
        where,
        // 启用的排前面（枚举声明顺序 DRAFT→ACTIVE→ARCHIVED），再按更新时间倒序
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: templateListInclude,
      }),
      this.prisma.appraisalTemplate.count({ where }),
    ]);
    return { items, total };
  }

  /** 统计与列表同口径；启用模板指标数用单独 count，避免把明细拉回内存 */
  async summary(filter: TemplateFilter): Promise<{
    total: number;
    draft: number;
    active: number;
    archived: number;
    activeIndicators: number;
  }> {
    const where = buildWhere(filter);
    const grouped = await this.prisma.appraisalTemplate.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    });
    const activeIndicators = await this.prisma.appraisalTemplateIndicator.count({
      where: {
        template: {
          deletedAt: null,
          status: 'ACTIVE',
          ...(filter.keyword
            ? {
                OR: [
                  { code: { contains: filter.keyword } },
                  { nameZh: { contains: filter.keyword } },
                  { nameVi: { contains: filter.keyword } },
                  { nameEn: { contains: filter.keyword } },
                ],
              }
            : {}),
        },
      },
    });
    const pick = (status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'): number =>
      grouped.find((row) => row.status === status)?._count._all ?? 0;
    return {
      total: grouped.reduce((sum, row) => sum + row._count._all, 0),
      draft: pick('DRAFT'),
      active: pick('ACTIVE'),
      archived: pick('ARCHIVED'),
      activeIndicators,
    };
  }

  findDetail(id: string): Promise<TemplateDetailRow | null> {
    return this.prisma.appraisalTemplate.findFirst({
      where: { id, deletedAt: null },
      include: templateDetailInclude,
    });
  }

  /** 轻量投影：状态流转、删除前的状态判断只取必要字段 */
  findBrief(id: string): Promise<{
    id: string;
    status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
    version: number;
    maxScore: Prisma.Decimal;
  } | null> {
    return this.prisma.appraisalTemplate.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, status: true, version: true, maxScore: true },
    });
  }

  /** 编号唯一性检查（含已软删的记录，避免同编号复活冲突） */
  async codeExists(code: string, excludeId?: string): Promise<boolean> {
    const count = await this.prisma.appraisalTemplate.count({
      where: { code, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    return count > 0;
  }

  /** 新建：主表 + 指标 + 评分区间一次事务写入，返回新模板 id */
  async create(
    data: TemplateWriteData,
    indicators: IndicatorWriteData[],
    grades: GradeWriteData[],
    actorId: string,
  ): Promise<string> {
    const id = await this.prisma.$transaction(async (tx) => {
      const template = await tx.appraisalTemplate.create({
        data: { ...data, createdBy: actorId, updatedBy: actorId },
        select: { id: true },
      });
      await tx.appraisalTemplateIndicator.createMany({
        data: indicators.map((item) => ({ ...item, templateId: template.id })),
      });
      await tx.appraisalTemplateGrade.createMany({
        data: grades.map((item) => ({ ...item, templateId: template.id })),
      });
      return template.id;
    });
    return id;
  }

  /**
   * 整体更新（乐观锁）：版本不匹配或已删除返回 0，由 Service 抛 409。
   * 子表采用「先清后建」，与参与人维护方式一致，避免逐条 diff。
   */
  async update(
    id: string,
    version: number,
    data: TemplateWriteData,
    indicators: IndicatorWriteData[],
    grades: GradeWriteData[],
    actorId: string,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.appraisalTemplate.updateMany({
        where: { id, version, deletedAt: null },
        data: { ...data, updatedBy: actorId, version: { increment: 1 } },
      });
      if (result.count === 0) return 0;
      await tx.appraisalTemplateIndicator.deleteMany({ where: { templateId: id } });
      await tx.appraisalTemplateGrade.deleteMany({ where: { templateId: id } });
      await tx.appraisalTemplateIndicator.createMany({
        data: indicators.map((item) => ({ ...item, templateId: id })),
      });
      await tx.appraisalTemplateGrade.createMany({
        data: grades.map((item) => ({ ...item, templateId: id })),
      });
      return result.count;
    });
  }

  /** 仅状态流转（启用/归档/退回草稿），不动明细 */
  async updateStatus(
    id: string,
    version: number,
    status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED',
    actorId: string,
  ): Promise<number> {
    const result = await this.prisma.appraisalTemplate.updateMany({
      where: { id, version, deletedAt: null },
      data: { status, updatedBy: actorId, version: { increment: 1 } },
    });
    return result.count;
  }

  /** 软删除（乐观锁） */
  async softDelete(id: string, version: number, actorId: string): Promise<number> {
    const result = await this.prisma.appraisalTemplate.updateMany({
      where: { id, version, deletedAt: null },
      data: { deletedAt: new Date(), updatedBy: actorId, version: { increment: 1 } },
    });
    return result.count;
  }
}