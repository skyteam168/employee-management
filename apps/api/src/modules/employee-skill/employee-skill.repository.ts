import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { EmployeeScopeFilter } from '../../core/data-scope/data-scope.service';

/** 技能评定行（带等级定义，用于展示当前等级标准） */
const skillInclude = {
  skill: { include: { levels: { orderBy: { level: 'asc' as const } } } },
} satisfies Prisma.EmployeeSkillInclude;

/**
 * 员工技能与证书数据访问（M1-06）。
 * - 技能按「员工 + 技能」唯一，保存走 upsert，不产生重复评定行；
 * - 证书物理删除；更新/删除一律同时限定 employeeId，跨员工操作得到 count=0 由 service 转 404。
 */
@Injectable()
export class EmployeeSkillRepository {
  constructor(private readonly prisma: PrismaService) {}

  findEmployee(id: string) {
    return this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        deptId: true,
        positionId: true,
        employeeNo: true,
        displayName: true,
      },
    });
  }

  findSkill(id: string) {
    return this.prisma.skill.findUnique({ where: { id } });
  }

  listEmployeeSkills(employeeId: string) {
    return this.prisma.employeeSkill.findMany({
      where: { employeeId },
      include: skillInclude,
      orderBy: { skill: { code: 'asc' } },
    });
  }

  positionRequirements(positionId: string) {
    return this.prisma.positionSkill.findMany({
      where: { positionId },
      select: { skillId: true, requiredLevel: true },
    });
  }

  upsertEmployeeSkill(
    employeeId: string,
    skillId: string,
    data: { level: number; assessedAt: Date | null; assessedBy: string; remark: string | null },
  ) {
    return this.prisma.employeeSkill.upsert({
      where: { employeeId_skillId: { employeeId, skillId } },
      create: { employeeId, skillId, ...data },
      update: data,
    });
  }

  async deleteEmployeeSkill(id: string, employeeId: string): Promise<number> {
    const result = await this.prisma.employeeSkill.deleteMany({ where: { id, employeeId } });
    return result.count;
  }

  /** 评定人显示名（assessedBy 存 userId，无外键关系，按需批量查） */
  findUserNames(ids: string[]) {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, displayName: true },
    });
  }

  listCertificates(employeeId: string) {
    return this.prisma.employeeCertificate.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    });
  }

  findCertificate(id: string, employeeId: string) {
    return this.prisma.employeeCertificate.findFirst({ where: { id, employeeId } });
  }

  createCertificate(data: Prisma.EmployeeCertificateUncheckedCreateInput) {
    return this.prisma.employeeCertificate.create({ data });
  }

  updateCertificate(id: string, employeeId: string, data: Prisma.EmployeeCertificateUpdateManyMutationInput) {
    return this.prisma.employeeCertificate.updateMany({ where: { id, employeeId }, data });
  }

  async deleteCertificate(id: string, employeeId: string): Promise<number> {
    const result = await this.prisma.employeeCertificate.deleteMany({ where: { id, employeeId } });
    return result.count;
  }

  /**
   * 到期提醒候选集：范围内员工、有到期日的证书。
   * 汇总口径与窗口筛选都在 service 里算，避免 summary 与列表口径不一致。
   */
  listExpiringCertificates(scope: EmployeeScopeFilter, deptId?: string) {
    return this.prisma.employeeCertificate.findMany({
      where: {
        expireDate: { not: null },
        employee: {
          deletedAt: null,
          ...(scope as Prisma.EmployeeWhereInput),
          ...(deptId ? { deptId } : {}),
        },
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeNo: true,
            displayName: true,
            dept: { select: { nameZh: true, nameVi: true } },
          },
        },
      },
      orderBy: { expireDate: 'asc' },
    });
  }
}