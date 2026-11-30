import { Injectable } from '@nestjs/common';
import { Dept, Employee, FileObject, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { normalizeVietnamese } from '../../common/utils/text.util';
import type { ResolvedScope } from '../../core/context/auth-context';
import { OutboxEnqueuer } from '../../core/outbox/outbox-enqueuer.service';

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
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxEnqueuer,
  ) {}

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

    // M6-32：传了 deptId 但子树为空（部门不在本账号可见组织内）时必须返回 0 条，
    // 早前用 length > 0 判断会把越权过滤静默忽略，变成返回本部门全量。
    if (filter.deptIdIn !== undefined) and.push({ deptId: { in: filter.deptIdIn } });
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

  /** M6-30-5：员工关联的登录账号 ID（离职后清权限缓存、回收账号用） */
  async findUserIdsByEmployeeId(employeeId: string): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { employeeId, deletedAt: null },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  update(id: string, data: Prisma.EmployeeUncheckedUpdateInput): Promise<Employee> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.statusOf(tx, id);
      const updated = await tx.employee.update({ where: { id }, data });
      await this.enqueueResigned(tx, id, before, data.employmentStatus);
      return updated;
    });
  }

  /** 乐观锁更新：仅当 version 匹配才写入，返回影响行数 */
  async updateWithVersion(
    id: string,
    version: number,
    data: Prisma.EmployeeUncheckedUpdateInput,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.statusOf(tx, id);
      const result = await tx.employee.updateMany({
        where: { id, version, deletedAt: null },
        data: { ...data, version: version + 1 },
      });
      if (result.count === 1) await this.enqueueResigned(tx, id, before, data.employmentStatus);
      return result.count;
    });
  }

  /** 更新前的在职状态（用于判定「非 RESIGNED → RESIGNED」跃迁） */
  private async statusOf(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<Employee['employmentStatus'] | null> {
    const row = await tx.employee.findUnique({ where: { id }, select: { employmentStatus: true } });
    return row?.employmentStatus ?? null;
  }

  /**
   * 离职事件（M5-06）：仅当本次写入把状态从非 RESIGNED 改成 RESIGNED 才写，
   * 与员工更新同事务；重复保存已在职状态不重发（rule.md §10.4 只含 ID 与摘要）。
   */
  private async enqueueResigned(
    tx: Prisma.TransactionClient,
    id: string,
    before: Employee['employmentStatus'] | null,
    nextStatus: Prisma.EmployeeUncheckedUpdateInput['employmentStatus'],
  ): Promise<void> {
    if (nextStatus !== 'RESIGNED' || before === 'RESIGNED') return;
    // M6-30-5：离职即冻结登录账号（status=0）并递增令牌版本，已签发的 access / refresh 令牌立刻失效；
    // 重新入职需管理员在用户管理里重新启用账号（status=1），旧令牌不会回魂。
    await tx.user.updateMany({
      where: { employeeId: id, deletedAt: null },
      data: { status: 0, tokenVersion: { increment: 1 } },
    });
    const employee = await tx.employee.findUnique({
      where: { id },
      select: {
        employeeNo: true,
        displayName: true,
        deptId: true,
        positionName: true,
        employmentStatus: true,
        leaveDate: true,
        dept: { select: { nameZh: true } },
      },
    });
    if (!employee) return;
    await this.outbox.enqueue(tx, {
      eventType: 'employee.resigned',
      aggregateId: id,
      payload: {
        employeeId: id,
        employeeNo: employee.employeeNo,
        employeeName: employee.displayName,
        deptId: employee.deptId,
        deptName: employee.dept.nameZh,
        positionName: employee.positionName,
        employmentStatus: employee.employmentStatus,
        leaveDate: employee.leaveDate ? employee.leaveDate.toISOString().slice(0, 10) : null,
      },
    });
  }

  softDelete(id: string): Promise<Employee> {
    return this.prisma.employee.update({
      where: { id },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    });
  }

  /** 照片落库：sys_file 一行（M6-27 员工照片） */
  createFileObject(data: Prisma.FileObjectUncheckedCreateInput): Promise<FileObject> {
    return this.prisma.fileObject.create({ data });
  }

  /** 按 id 取 sys_file（照片读取时校验 bizType 与归属） */
  findFileObject(id: string): Promise<FileObject | null> {
    return this.prisma.fileObject.findUnique({ where: { id } });
  }

  /** 删除 sys_file 行（替换/清空照片时清理旧文件，磁盘删除由调用方处理） */
  deleteFileObject(id: string): Promise<void> {
    return this.prisma.fileObject.delete({ where: { id } }).then(() => undefined);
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