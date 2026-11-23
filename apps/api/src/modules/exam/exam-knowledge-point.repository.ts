import { Injectable } from '@nestjs/common';
import { ExamKnowledgePoint, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 写库用字段（不含主键与审计列） */
export interface KnowledgePointWriteData {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  description?: string | null;
  enabled: boolean;
  sortOrder: number;
}

export interface KnowledgePointFilter {
  keyword?: string;
  enabled?: boolean;
}

/** 题库为全厂配置：where 只处理软删与业务筛选，不做数据范围裁剪 */
function buildWhere(filter: KnowledgePointFilter): Prisma.ExamKnowledgePointWhereInput {
  const where: Prisma.ExamKnowledgePointWhereInput = { deletedAt: null };
  if (filter.enabled !== undefined) where.enabled = filter.enabled;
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

@Injectable()
export class ExamKnowledgePointRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 列表 + 每个知识点被引用题数（软删题目不计），一次查完避免 N+1 */
  async list(filter: KnowledgePointFilter): Promise<Array<ExamKnowledgePoint & { questionCount: number }>> {
    const where = buildWhere(filter);
    const [rows, links] = await this.prisma.$transaction([
      this.prisma.examKnowledgePoint.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      }),
      this.prisma.examQuestionKnowledgePoint.findMany({
        where: { question: { deletedAt: null } },
        select: { knowledgePointId: true },
      }),
    ]);
    const countMap = new Map<string, number>();
    for (const link of links) {
      countMap.set(link.knowledgePointId, (countMap.get(link.knowledgePointId) ?? 0) + 1);
    }
    return rows.map((row) => ({ ...row, questionCount: countMap.get(row.id) ?? 0 }));
  }

  findById(id: string): Promise<ExamKnowledgePoint | null> {
    return this.prisma.examKnowledgePoint.findFirst({ where: { id, deletedAt: null } });
  }

  /** 编号唯一性检查（含已软删记录，避免同编号复活冲突） */
  async codeExists(code: string, excludeId?: string): Promise<boolean> {
    const count = await this.prisma.examKnowledgePoint.count({
      where: { code, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    return count > 0;
  }

  /** 当前最大排序号：新知识点缺省排到末尾 */
  async maxSortOrder(): Promise<number> {
    const row = await this.prisma.examKnowledgePoint.aggregate({
      where: { deletedAt: null },
      _max: { sortOrder: true },
    });
    return row._max.sortOrder ?? 0;
  }

  create(data: KnowledgePointWriteData, actorId: string): Promise<ExamKnowledgePoint> {
    return this.prisma.examKnowledgePoint.create({
      data: { ...data, createdBy: actorId, updatedBy: actorId },
    });
  }

  /** 乐观锁更新：版本不匹配或已删除返回 0 */
  async update(id: string, version: number, data: KnowledgePointWriteData, actorId: string): Promise<number> {
    const result = await this.prisma.examKnowledgePoint.updateMany({
      where: { id, version, deletedAt: null },
      data: { ...data, updatedBy: actorId, version: { increment: 1 } },
    });
    return result.count;
  }

  /** 软删除（乐观锁） */
  async softDelete(id: string, version: number, actorId: string): Promise<number> {
    const result = await this.prisma.examKnowledgePoint.updateMany({
      where: { id, version, deletedAt: null },
      data: { deletedAt: new Date(), updatedBy: actorId, version: { increment: 1 } },
    });
    return result.count;
  }

  /** 被有效题目引用的次数（停用/删除前的引用检查） */
  async countReferences(id: string): Promise<number> {
    return this.prisma.examQuestionKnowledgePoint.count({
      where: { knowledgePointId: id, question: { deletedAt: null } },
    });
  }

  /** 题目提交的知识点 id 校验：返回存在的记录（含停用，由 Service 判断是否允许使用） */
  findManyByIds(ids: string[]): Promise<Array<Pick<ExamKnowledgePoint, 'id' | 'enabled'>>> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.examKnowledgePoint.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, enabled: true },
    });
  }
}