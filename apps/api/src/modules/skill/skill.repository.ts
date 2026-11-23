import { Injectable } from '@nestjs/common';
import { Position, Prisma, Skill, SkillLevel } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

type SkillWithCounts = Skill & {
  levels: SkillLevel[];
  _count: { employeeSkills: number; positionRequirements: number };
};

type RequirementWithSkill = {
  skillId: string;
  requiredLevel: number;
  skill: Skill;
};

export interface SkillFilter {
  keyword?: string;
  category?: string;
  status?: number;
}

@Injectable()
export class SkillRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(filter: SkillFilter): Promise<SkillWithCounts[]> {
    const where: Prisma.SkillWhereInput = {};
    if (filter.category) where.category = filter.category;
    if (typeof filter.status === 'number') where.status = filter.status;
    if (filter.keyword) {
      const kw = filter.keyword.trim();
      where.OR = [
        { code: { contains: kw } },
        { nameZh: { contains: kw } },
        { nameVi: { contains: kw } },
        { nameEn: { contains: kw } },
      ];
    }
    return this.prisma.skill.findMany({
      where,
      orderBy: [{ code: 'asc' }],
      include: {
        levels: { orderBy: { level: 'asc' } },
        _count: { select: { employeeSkills: true, positionRequirements: true } },
      },
    }) as Promise<SkillWithCounts[]>;
  }

  findById(id: string): Promise<SkillWithCounts | null> {
    return this.prisma.skill.findUnique({
      where: { id },
      include: {
        levels: { orderBy: { level: 'asc' } },
        _count: { select: { employeeSkills: true, positionRequirements: true } },
      },
    }) as Promise<SkillWithCounts | null>;
  }

  findByCode(code: string): Promise<Skill | null> {
    return this.prisma.skill.findUnique({ where: { code } });
  }

  create(data: Prisma.SkillUncheckedCreateInput): Promise<Skill> {
    return this.prisma.skill.create({ data });
  }

  update(id: string, data: Prisma.SkillUncheckedUpdateInput): Promise<Skill> {
    return this.prisma.skill.update({ where: { id }, data });
  }

  remove(id: string): Promise<Skill> {
    return this.prisma.skill.delete({ where: { id } });
  }

  /** 5 条等级定义整体覆盖：先删后建，保证 level 唯一约束不冲突 */
  replaceLevels(
    skillId: string,
    levels: Array<{ level: number; descZh: string; descVi: string; descEn?: string | null }>,
  ): Promise<SkillLevel[]> {
    return this.prisma.$transaction(async (tx) => {
      await tx.skillLevel.deleteMany({ where: { skillId } });
      await tx.skillLevel.createMany({
        data: levels.map((item) => ({
          skillId,
          level: item.level,
          descZh: item.descZh,
          descVi: item.descVi,
          descEn: item.descEn ?? null,
        })),
      });
      return tx.skillLevel.findMany({ where: { skillId }, orderBy: { level: 'asc' } });
    });
  }

  async categories(): Promise<string[]> {
    const rows = await this.prisma.skill.findMany({
      where: { category: { not: null } },
      distinct: ['category'],
      select: { category: true },
      orderBy: { category: 'asc' },
    });
    return rows.map((row) => row.category as string).filter(Boolean);
  }

  // ===== 岗位要求矩阵 =====

  findPositions(): Promise<Position[]> {
    return this.prisma.position.findMany({ orderBy: [{ code: 'asc' }] });
  }

  findPosition(id: string): Promise<Position | null> {
    return this.prisma.position.findUnique({ where: { id } });
  }

  findRequirements(positionId: string): Promise<RequirementWithSkill[]> {
    return this.prisma.positionSkill.findMany({
      where: { positionId },
      orderBy: { skill: { code: 'asc' } },
      select: { skillId: true, requiredLevel: true, skill: true },
    }) as Promise<RequirementWithSkill[]>;
  }

  /** 岗位矩阵整体覆盖：先清空该岗位旧行，再写入新行 */
  replaceRequirements(
    positionId: string,
    items: Array<{ skillId: string; requiredLevel: number }>,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await tx.positionSkill.deleteMany({ where: { positionId } });
      if (items.length > 0) {
        await tx.positionSkill.createMany({
          data: items.map((item) => ({ positionId, ...item })),
        });
      }
      return tx.positionSkill.count({ where: { positionId } });
    });
  }

  countSkills(ids: string[]): Promise<number> {
    return this.prisma.skill.count({ where: { id: { in: ids } } });
  }
}