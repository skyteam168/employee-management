import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 子表创建入参：employeeId 由调用方显式传入，故从 UncheckedCreateInput 中排除 */
type StripEmployeeId<T> = Omit<T, 'employeeId'>;
type EducationCreate = StripEmployeeId<Prisma.EmployeeEducationUncheckedCreateInput>;
type ContractCreate = StripEmployeeId<Prisma.EmployeeContractUncheckedCreateInput>;
type TransferCreate = StripEmployeeId<Prisma.EmployeeTransferUncheckedCreateInput>;
type EmergencyCreate = StripEmployeeId<Prisma.EmployeeEmergencyUncheckedCreateInput>;

/**
 * 员工子表数据访问（M1-01）：教育经历 / 合同 / 厂内调动 / 紧急联系人。
 * - 子表无软删除字段，删除即物理删除；
 * - 更新/删除一律带 employeeId 条件（where 里同时限定 id + employeeId），
 *   跨员工改别的员工的子记录会得到 count=0，由 service 转成 404。
 */
@Injectable()
export class EmployeeProfileRepository {
  constructor(private readonly prisma: PrismaService) {}

  findEmployee(id: string) {
    return this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, deptId: true, employeeNo: true, nameVi: true, nameZh: true },
    });
  }

  findDept(id: string) {
    return this.prisma.dept.findUnique({
      where: { id },
      select: { id: true, nameZh: true, nameVi: true, type: true },
    });
  }

  listVisibleDepts(visibleIds: string[] | null) {
    return this.prisma.dept.findMany({
      where: { status: 1, ...(visibleIds ? { id: { in: visibleIds } } : {}) },
      select: { id: true, nameZh: true, nameVi: true, type: true },
      orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }],
    });
  }

  /** 调动同时同步主档部门（乐观锁 version 自增，避免并发覆盖） */
  updateEmployeeDept(employeeId: string, deptId: string) {
    return this.prisma.employee.update({
      where: { id: employeeId },
      data: { deptId, version: { increment: 1 } },
    });
  }

  findDeptNames(ids: string[]) {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.dept.findMany({
      where: { id: { in: ids } },
      select: { id: true, nameZh: true, nameVi: true, type: true },
    });
  }

  // ===== 教育经历 =====
  listEducations(employeeId: string) {
    return this.prisma.employeeEducation.findMany({
      where: { employeeId },
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  createEducation(employeeId: string, data: EducationCreate) {
    return this.prisma.employeeEducation.create({ data: { ...data, employeeId } });
  }

  async updateEducation(id: string, employeeId: string, data: Prisma.EmployeeEducationUpdateInput) {
    const res = await this.prisma.employeeEducation.updateMany({ where: { id, employeeId }, data });
    return res.count === 0 ? null : this.prisma.employeeEducation.findUnique({ where: { id } });
  }

  async removeEducation(id: string, employeeId: string) {
    const res = await this.prisma.employeeEducation.deleteMany({ where: { id, employeeId } });
    return res.count > 0;
  }

  // ===== 合同 =====
  listContracts(employeeId: string) {
    return this.prisma.employeeContract.findMany({
      where: { employeeId },
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  createContract(employeeId: string, data: ContractCreate) {
    return this.prisma.employeeContract.create({ data: { ...data, employeeId } });
  }

  async updateContract(id: string, employeeId: string, data: Prisma.EmployeeContractUpdateInput) {
    const res = await this.prisma.employeeContract.updateMany({ where: { id, employeeId }, data });
    return res.count === 0 ? null : this.prisma.employeeContract.findUnique({ where: { id } });
  }

  async removeContract(id: string, employeeId: string) {
    const res = await this.prisma.employeeContract.deleteMany({ where: { id, employeeId } });
    return res.count > 0;
  }

  // ===== 厂内调动 =====
  listTransfers(employeeId: string) {
    return this.prisma.employeeTransfer.findMany({
      where: { employeeId },
      orderBy: [{ transferDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  createTransfer(employeeId: string, data: TransferCreate) {
    return this.prisma.employeeTransfer.create({ data: { ...data, employeeId } });
  }

  async updateTransfer(id: string, employeeId: string, data: Prisma.EmployeeTransferUpdateInput) {
    const res = await this.prisma.employeeTransfer.updateMany({ where: { id, employeeId }, data });
    return res.count === 0 ? null : this.prisma.employeeTransfer.findUnique({ where: { id } });
  }

  async removeTransfer(id: string, employeeId: string) {
    const res = await this.prisma.employeeTransfer.deleteMany({ where: { id, employeeId } });
    return res.count > 0;
  }

  // ===== 紧急联系人 =====
  listEmergencies(employeeId: string) {
    return this.prisma.employeeEmergency.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'asc' },
    });
  }

  createEmergency(employeeId: string, data: EmergencyCreate) {
    return this.prisma.employeeEmergency.create({ data: { ...data, employeeId } });
  }

  async updateEmergency(id: string, employeeId: string, data: Prisma.EmployeeEmergencyUpdateInput) {
    const res = await this.prisma.employeeEmergency.updateMany({ where: { id, employeeId }, data });
    return res.count === 0 ? null : this.prisma.employeeEmergency.findUnique({ where: { id } });
  }

  async removeEmergency(id: string, employeeId: string) {
    const res = await this.prisma.employeeEmergency.deleteMany({ where: { id, employeeId } });
    return res.count > 0;
  }
}