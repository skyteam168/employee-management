import { Injectable } from '@nestjs/common';
import type {
  Employee,
  EmployeeContract,
  EmployeeEducation,
  EmployeeEmergency,
  EmployeeTransfer,
} from '@prisma/client';
import {
  ERRORS,
  type DeptOption,
  type EmployeeContractItem,
  type EmployeeEducationItem,
  type EmployeeEmergencyItem,
  type EmployeeTransferItem,
  type ContractStatus,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { DeptService } from '../dept/dept.service';
import {
  CreateContractDto,
  CreateEducationDto,
  CreateEmergencyDto,
  CreateTransferDto,
  UpdateContractDto,
  UpdateEducationDto,
  UpdateEmergencyDto,
  UpdateTransferDto,
} from './dto/employee-profile.dto';
import { EmployeeProfileRepository } from './employee-profile.repository';

type EmployeeStub = Pick<Employee, 'id' | 'deptId'>;

/** Date → YYYY-MM-DD（子表日期列统一按日输出，rule.md §6） */
const day = (value: Date | null | undefined): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

/** YYYY-MM-DD → Date（UTC 零点，与 @db.Date 对齐） */
const toDate = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

/** 去掉 undefined，保证 PATCH 不会把未传字段写成 null */
function defined<T extends object>(input: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(input).filter(([, v]) => v !== undefined && v !== ''),
  ) as Partial<T>;
}

/**
 * 员工子表用例（M1-01）。
 * 数据范围：先按主档判定当前账号能否看到该员工，再放行子表读写（rule.md §4.3）；
 * 写操作由 HTTP 层 @Audit 记录审计。
 */
@Injectable()
export class EmployeeProfileService {
  constructor(
    private readonly repo: EmployeeProfileRepository,
    private readonly dataScope: DataScopeService,
    private readonly deptService: DeptService,
  ) {}

  private async assertEmployee(employeeId: string, auth: RequestAuth): Promise<EmployeeStub> {
    const emp = await this.repo.findEmployee(employeeId);
    if (!emp) throw new BizException(ERRORS.EMP_NOT_FOUND);
    if (!this.dataScope.canAccessEmployee(auth.scope, emp.id, emp.deptId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN);
    }
    return emp;
  }

  // ===== 教育经历 =====
  async listEducations(employeeId: string, auth: RequestAuth): Promise<EmployeeEducationItem[]> {
    await this.assertEmployee(employeeId, auth);
    const rows = await this.repo.listEducations(employeeId);
    return rows.map((row) => this.toEducation(row));
  }

  async createEducation(employeeId: string, dto: CreateEducationDto, auth: RequestAuth): Promise<EmployeeEducationItem> {
    await this.assertEmployee(employeeId, auth);
    const row = await this.repo.createEducation(employeeId, {
      school: dto.school,
      major: dto.major ?? null,
      degree: dto.degree ?? null,
      startDate: dto.startDate ? toDate(dto.startDate) : null,
      endDate: dto.endDate ? toDate(dto.endDate) : null,
      graduated: dto.graduated ?? true,
      remark: dto.remark ?? null,
    });
    return this.toEducation(row);
  }

  async updateEducation(employeeId: string, id: string, dto: UpdateEducationDto, auth: RequestAuth): Promise<EmployeeEducationItem> {
    await this.assertEmployee(employeeId, auth);
    const data = defined({
      school: dto.school,
      major: dto.major,
      degree: dto.degree,
      startDate: dto.startDate ? toDate(dto.startDate) : undefined,
      endDate: dto.endDate ? toDate(dto.endDate) : undefined,
      graduated: dto.graduated,
      remark: dto.remark,
    });
    const row = await this.repo.updateEducation(id, employeeId, data);
    if (!row) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return this.toEducation(row);
  }

  async removeEducation(employeeId: string, id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    await this.assertEmployee(employeeId, auth);
    const ok = await this.repo.removeEducation(id, employeeId);
    if (!ok) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return { deleted: true };
  }

  // ===== 合同 =====
  async listContracts(employeeId: string, auth: RequestAuth): Promise<EmployeeContractItem[]> {
    await this.assertEmployee(employeeId, auth);
    const rows = await this.repo.listContracts(employeeId);
    return rows.map((row) => this.toContract(row));
  }

  async createContract(employeeId: string, dto: CreateContractDto, auth: RequestAuth): Promise<EmployeeContractItem> {
    await this.assertEmployee(employeeId, auth);
    const row = await this.repo.createContract(employeeId, {
      contractNo: dto.contractNo,
      contractType: dto.contractType,
      startDate: toDate(dto.startDate),
      endDate: dto.endDate ? toDate(dto.endDate) : null,
      signDate: dto.signDate ? toDate(dto.signDate) : null,
      status: dto.status ?? 'ACTIVE',
      remark: dto.remark ?? null,
    });
    return this.toContract(row);
  }

  async updateContract(employeeId: string, id: string, dto: UpdateContractDto, auth: RequestAuth): Promise<EmployeeContractItem> {
    await this.assertEmployee(employeeId, auth);
    const data = defined({
      contractNo: dto.contractNo,
      contractType: dto.contractType,
      startDate: dto.startDate ? toDate(dto.startDate) : undefined,
      endDate: dto.endDate ? toDate(dto.endDate) : undefined,
      signDate: dto.signDate ? toDate(dto.signDate) : undefined,
      status: dto.status,
      remark: dto.remark,
    });
    const row = await this.repo.updateContract(id, employeeId, data);
    if (!row) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return this.toContract(row);
  }

  async removeContract(employeeId: string, id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    await this.assertEmployee(employeeId, auth);
    const ok = await this.repo.removeContract(id, employeeId);
    if (!ok) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return { deleted: true };
  }

  // ===== 厂内调动 =====
  /** 调动可选部门：只返回当前账号数据范围内、启用状态的部门 */
  async deptOptions(auth: RequestAuth): Promise<DeptOption[]> {
    const depts = await this.deptService.flat(auth);
    return depts
      .filter((dept) => dept.status === 1)
      .map((dept) => ({ id: dept.id, nameZh: dept.nameZh, nameVi: dept.nameVi, type: dept.type }));
  }

  async listTransfers(employeeId: string, auth: RequestAuth): Promise<EmployeeTransferItem[]> {
    await this.assertEmployee(employeeId, auth);
    const rows = await this.repo.listTransfers(employeeId);
    return this.withDeptNames(rows);
  }

  async createTransfer(employeeId: string, dto: CreateTransferDto, auth: RequestAuth): Promise<EmployeeTransferItem> {
    const emp = await this.assertEmployee(employeeId, auth);
    const toDept = await this.repo.findDept(dto.toDeptId);
    if (!toDept) throw new BizException(ERRORS.ORG_NOT_FOUND);
    if (!this.dataScope.canAccessDept(auth.scope, dto.toDeptId)) throw new BizException(ERRORS.AUTH_FORBIDDEN);

    const fromDeptId = dto.fromDeptId ?? emp.deptId ?? null;
    if (fromDeptId) {
      const fromDept = await this.repo.findDept(fromDeptId);
      if (!fromDept) throw new BizException(ERRORS.ORG_NOT_FOUND);
    }

    // 调动即生效：写历史 + 同步主档部门（version 自增，供前端乐观锁判断）
    const [row] = await Promise.all([
      this.repo.createTransfer(employeeId, {
        fromDeptId,
        toDeptId: dto.toDeptId,
        transferDate: toDate(dto.transferDate),
        reason: dto.reason ?? null,
        remark: dto.remark ?? null,
      }),
      this.repo.updateEmployeeDept(employeeId, dto.toDeptId),
    ]);
    const [item] = await this.withDeptNames([row]);
    return item;
  }

  async updateTransfer(employeeId: string, id: string, dto: UpdateTransferDto, auth: RequestAuth): Promise<EmployeeTransferItem> {
    await this.assertEmployee(employeeId, auth);
    if (dto.toDeptId && !this.dataScope.canAccessDept(auth.scope, dto.toDeptId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN);
    }
    const data = defined({
      fromDeptId: dto.fromDeptId,
      toDeptId: dto.toDeptId,
      transferDate: dto.transferDate ? toDate(dto.transferDate) : undefined,
      reason: dto.reason,
      remark: dto.remark,
    });
    const row = await this.repo.updateTransfer(id, employeeId, data);
    if (!row) throw new BizException(ERRORS.SYS_NOT_FOUND);
    const [item] = await this.withDeptNames([row]);
    return item;
  }

  async removeTransfer(employeeId: string, id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    await this.assertEmployee(employeeId, auth);
    const ok = await this.repo.removeTransfer(id, employeeId);
    if (!ok) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return { deleted: true };
  }

  // ===== 紧急联系人 =====
  async listEmergencies(employeeId: string, auth: RequestAuth): Promise<EmployeeEmergencyItem[]> {
    await this.assertEmployee(employeeId, auth);
    const rows = await this.repo.listEmergencies(employeeId);
    return rows.map((row) => this.toEmergency(row));
  }

  async createEmergency(employeeId: string, dto: CreateEmergencyDto, auth: RequestAuth): Promise<EmployeeEmergencyItem> {
    await this.assertEmployee(employeeId, auth);
    const row = await this.repo.createEmergency(employeeId, {
      contactName: dto.contactName,
      relation: dto.relation ?? null,
      phone: dto.phone ?? null,
      address: dto.address ?? null,
    });
    return this.toEmergency(row);
  }

  async updateEmergency(employeeId: string, id: string, dto: UpdateEmergencyDto, auth: RequestAuth): Promise<EmployeeEmergencyItem> {
    await this.assertEmployee(employeeId, auth);
    const data = defined({
      contactName: dto.contactName,
      relation: dto.relation,
      phone: dto.phone,
      address: dto.address,
    });
    const row = await this.repo.updateEmergency(id, employeeId, data);
    if (!row) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return this.toEmergency(row);
  }

  async removeEmergency(employeeId: string, id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    await this.assertEmployee(employeeId, auth);
    const ok = await this.repo.removeEmergency(id, employeeId);
    if (!ok) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return { deleted: true };
  }

  // ===== 映射 =====
  private async withDeptNames(rows: EmployeeTransfer[]): Promise<EmployeeTransferItem[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.fromDeptId, r.toDeptId]).filter(Boolean))] as string[];
    const depts = await this.repo.findDeptNames(ids);
    const nameMap = new Map(depts.map((d) => [d.id, d]));
    return rows.map((row) => ({
      id: row.id,
      employeeId: row.employeeId,
      fromDeptId: row.fromDeptId,
      fromDeptName: row.fromDeptId ? (nameMap.get(row.fromDeptId)?.nameZh ?? null) : null,
      toDeptId: row.toDeptId,
      toDeptName: nameMap.get(row.toDeptId)?.nameZh ?? null,
      transferDate: day(row.transferDate) as string,
      reason: row.reason,
      remark: row.remark,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  private toEducation(row: EmployeeEducation): EmployeeEducationItem {
    return {
      id: row.id,
      employeeId: row.employeeId,
      school: row.school,
      major: row.major,
      degree: row.degree,
      startDate: day(row.startDate),
      endDate: day(row.endDate),
      graduated: row.graduated,
      remark: row.remark,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toContract(row: EmployeeContract): EmployeeContractItem {
    return {
      id: row.id,
      employeeId: row.employeeId,
      contractNo: row.contractNo,
      contractType: row.contractType,
      startDate: day(row.startDate) as string,
      endDate: day(row.endDate),
      signDate: day(row.signDate),
      status: row.status as ContractStatus,
      remark: row.remark,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toEmergency(row: EmployeeEmergency): EmployeeEmergencyItem {
    return {
      id: row.id,
      employeeId: row.employeeId,
      contactName: row.contactName,
      relation: row.relation,
      phone: row.phone,
      address: row.address,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
