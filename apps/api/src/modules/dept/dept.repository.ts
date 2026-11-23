import { Injectable } from '@nestjs/common';
import { Dept, DeptType, EmploymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class DeptRepository {
  constructor(private readonly prisma: PrismaService) {}

  findVisible(visibleDeptIds: string[] | null): Promise<Dept[]> {
    const where: Prisma.DeptWhereInput = { deletedAt: null };
    if (visibleDeptIds) where.id = { in: visibleDeptIds };
    return this.prisma.dept.findMany({
      where,
      orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }],
    });
  }

  findById(id: string): Promise<Dept | null> {
    return this.prisma.dept.findFirst({ where: { id, deletedAt: null } });
  }

  findByIds(ids: string[]): Promise<Dept[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.dept.findMany({ where: { id: { in: ids }, deletedAt: null } });
  }

  findByCode(code: string): Promise<Dept | null> {
    return this.prisma.dept.findUnique({ where: { code } });
  }

  create(data: Prisma.DeptUncheckedCreateInput): Promise<Dept> {
    return this.prisma.dept.create({ data });
  }

  update(id: string, data: Prisma.DeptUncheckedUpdateInput): Promise<Dept> {
    return this.prisma.dept.update({ where: { id }, data });
  }

  softDelete(id: string): Promise<Dept> {
    return this.prisma.dept.update({
      where: { id },
      data: { deletedAt: new Date(), status: 0 },
    });
  }

  countChildren(parentId: string): Promise<number> {
    return this.prisma.dept.count({ where: { parentId, deletedAt: null } });
  }

  /**
   * 跨域只读计数：删除组织前确认无人。
   * 说明：不在 Dept 模块引用 EmployeeRepository，避免 Service 之间相互依赖（rule.md §3.1-7）。
   */
  countEmployees(deptId: string): Promise<number> {
    return this.prisma.employee.count({ where: { deptId, deletedAt: null } });
  }

  /**
   * 组织树各节点在职人数（一次 groupBy，避免 N+1）。
   * 口径：未软删除 + 非离职（RESIGNED），与页面「在职人数」一致；
   * 删除组织前的占位校验仍用 countEmployees（含离职，防丢历史）。
   */
  async countEmployeesGrouped(
    deptIds: string[],
  ): Promise<Array<{ deptId: string; _count: { _all: number } }>> {
    if (deptIds.length === 0) return [];
    const rows = await this.prisma.employee.groupBy({
      by: ['deptId'],
      where: {
        deptId: { in: deptIds },
        deletedAt: null,
        employmentStatus: { not: EmploymentStatus.RESIGNED },
      },
      orderBy: { deptId: 'asc' },
      _count: { _all: true },
    });
    return rows;
  }

  /** 切换上级后批量重算子树 path/level（单事务，禁止出现半截路径） */
  async cascadePath(oldPrefix: string, newPrefix: string, levelDelta: number): Promise<void> {
    const descendants = await this.prisma.dept.findMany({
      where: { path: { startsWith: oldPrefix }, deletedAt: null },
      select: { id: true, path: true, level: true },
    });
    await this.prisma.$transaction(
      descendants.map((dept) =>
        this.prisma.dept.update({
          where: { id: dept.id },
          data: {
            path: `${newPrefix}${dept.path.slice(oldPrefix.length)}`,
            level: dept.level + levelDelta,
          },
        }),
      ),
    );
  }

  findByType(type: DeptType): Promise<Dept[]> {
    return this.prisma.dept.findMany({
      where: { type, deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
  }
}