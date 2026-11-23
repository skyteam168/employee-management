import { Injectable } from '@nestjs/common';
import { EmploymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { EmployeeScopeFilter } from '../../core/data-scope/data-scope.service';

/** 计入看板的在职状态：试用与在职（离职/停职不计入分母） */
export const ACTIVE_STATUSES: EmploymentStatus[] = [
  EmploymentStatus.PROBATION,
  EmploymentStatus.ACTIVE,
];

export interface BoardSkillFilter {
  keyword?: string;
  category?: string;
}

/**
 * 技能矩阵看板数据访问（M1-07）。
 * 不新增表：员工主档（车间归属）+ hr_employee_skill（评定）+ hr_position_skill（岗位要求）直接聚合。
 */
@Injectable()
export class SkillBoardRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 数据范围内的在职员工（只取聚合需要的四列） */
  findActiveEmployees(scopeWhere: EmployeeScopeFilter, workshopId?: string) {
    const where: Prisma.EmployeeWhereInput = {
      deletedAt: null,
      employmentStatus: { in: ACTIVE_STATUSES },
      ...(scopeWhere as Prisma.EmployeeWhereInput),
    };
    if (workshopId) where.workshopId = workshopId;
    return this.prisma.employee.findMany({
      where,
      select: { id: true, workshopId: true, positionId: true, deptId: true },
    });
  }

  /** 技能列（仅启用中的技能），按分类 + 编码排序 */
  findSkills(filter: BoardSkillFilter) {
    const where: Prisma.SkillWhereInput = { status: 1 };
    if (filter.category) where.category = filter.category;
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
      orderBy: [{ category: 'asc' }, { code: 'asc' }],
      select: {
        id: true,
        code: true,
        nameZh: true,
        nameVi: true,
        nameEn: true,
        category: true,
      },
    });
  }

  /** 指定员工 × 指定技能的评定记录 */
  findAssessments(employeeIds: string[], skillIds: string[]) {
    if (employeeIds.length === 0 || skillIds.length === 0) return Promise.resolve([]);
    return this.prisma.employeeSkill.findMany({
      where: { employeeId: { in: employeeIds }, skillId: { in: skillIds } },
      select: { employeeId: true, skillId: true, level: true },
    });
  }

  /** 岗位技能要求（用于缺口判定） */
  findRequirements(positionIds: string[]) {
    if (positionIds.length === 0) return Promise.resolve([]);
    return this.prisma.positionSkill.findMany({
      where: { positionId: { in: positionIds } },
      select: { positionId: true, skillId: true, requiredLevel: true },
    });
  }

  /** 车间名称（行头展示用） */
  findWorkshops(ids: string[]) {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.dept.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, code: true, nameZh: true, nameVi: true, sortOrder: true },
    });
  }
}