import { Injectable } from '@nestjs/common';
import { Dept, Employee, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { normalizeVietnamese } from '../../common/utils/text.util';
import type { ResolvedScope } from '../../core/context/auth-context';

export interface EmployeeListFilter {
  keyword?: string;
  /** 组织子树 id（由 service 展开，含选中节点自身） */
  deptIdIn?: string[];
  workshopId?: string;
  employmentStatus?: 'PROBATION' | 'ACTIVE' | 'SUSPENDED' | 'RESIGNED';
  employeeType?: 'STAFF' | 'CADRE';
  scope: ResolvedScope;
}

@Injectable()
export class EmployeeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列表查询：数据范围在这里强制拼装，调用方无法绕过（rule.md §4.3）。
   * 前端 deptId 只作为 AND 条件，与范围取交集，越权时自然返回空集。
   */
  private buildWhere(filter: EmployeeListFilter): Prisma.EmployeeWhereInput {
    const and: Prisma.EmployeeWhereInput[] = [{ deletedAt: null }];

    if (!filter.scope.all) {
      const or: Prisma.EmployeeWhereInput[] = [];
      if (filter.scope.deptIds.length > 0) or.push({ deptId: { in: filter.scope.deptIds } });
      if (filter.scope.selfEmployeeId) or.push({ id: filter.scope.selfEmployeeId });
      and.push(or.length > 0 ? { OR: or } : { id: { in: [] } });
    }

    if (filter.deptIdIn && filter.deptIdIn.length > 0) and.push({ deptId: { in: filter.deptIdIn } });
    if (filter.workshopId) and.push({ workshopId: filter.workshopId });
    if (filter.employmentStatus) and.push({ employmentStatus: filter.employmentStatus });
    if (filter.employeeType) and.push({ employeeType: filter.employeeType });

    if (filter.keyword) {
      const keyword = filter.keyword.trim();
      const normalized = normalizeVietnamese(keyword);
      and.push({
        OR: [
          { employeeNo: { contains: keyword } },
          { nameZh: { contains: keyword } },
          { nameVi: { contains: keyword } },
          { displayName: { contains: keyword } },
          { nameViNormalized: { contains: normalized } },
        ],
      });
    }

    return { AND: and };
  }

  async findPage(filter: EmployeeListFilter, page: number, pageSize: number) {
    const where = this.buildWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.employee.findMany({
        where,
        orderBy: [{ employeeNo: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { dept: { select: { id: true, nameZh: true, nameVi: true, nameEn: true, type: true } } },
      }),
      this.prisma.employee.count({ where }),
    ]);
    return { items, total };
  }

  async findForExport(filter: EmployeeListFilter, limit = 5000) {
    return this.prisma.employee.findMany({
      where: this.buildWhere(filter),
      orderBy: [{ employeeNo: 'asc' }],
      take: limit,
      include: { dept: { select: { nameZh: true, nameVi: true, type: true } } },
    });
  }

  findById(id: string) {
    return this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
      include: { dept: { select: { id: true, nameZh: true, nameVi: true, nameEn: true, type: true } } },
    });
  }

  findByEmployeeNo(employeeNo: string) {
    return this.prisma.employee.findUnique({ where: { employeeNo } });
  }

  /** Excel 导入预检：一次取回已存在的工号（含已软删除记录，工号全局唯一） */
  async findExistingEmployeeNos(employeeNos: string[]): Promise<string[]> {
    if (employeeNos.length === 0) return [];
    const rows = await this.prisma.employee.findMany({
      where: { employeeNo: { in: employeeNos } },
      select: { employeeNo: true },
    });
    return rows.map((row) => row.employeeNo);
  }

  create(data: Prisma.EmployeeUncheckedCreateInput): Promise<Employee> {
    return this.prisma.employee.create({ data });
  }

  update(id: string, data: Prisma.EmployeeUncheckedUpdateInput): Promise<Employee> {
    return this.prisma.employee.update({ where: { id }, data });
  }

  /** 乐观锁更新：仅当 version 匹配才写入，返回影响行数 */
  async updateWithVersion(
    id: string,
    version: number,
    data: Prisma.EmployeeUncheckedUpdateInput,
  ): Promise<number> {
    const result = await this.prisma.employee.updateMany({
      where: { id, version, deletedAt: null },
      data: { ...data, version: version + 1 },
    });
    return result.count;
  }

  softDelete(id: string): Promise<Employee> {
    return this.prisma.employee.update({
      where: { id },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    });
  }

  /** 组织名称映射（跨域只读，用于列表展示冗余的车间/部门/班组名） */
  findDeptNames(ids: string[]): Promise<Array<Pick<Dept, 'id' | 'nameZh' | 'nameVi'>>> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.dept.findMany({
      where: { id: { in: ids } },
      select: { id: true, nameZh: true, nameVi: true },
    });
  }
}