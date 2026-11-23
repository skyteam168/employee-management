import { Injectable } from '@nestjs/common';
import type { EmployeeCertificate } from '@prisma/client';
import {
  ERRORS,
  type CertificateExpiryResult,
  type CertificateExpirySummary,
  type CertificateItem,
  type CertificateStatus,
  type EmployeeSkillItem,
  type ExpiringCertificateItem,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import {
  CertificateExpiryQueryDto,
  CreateCertificateDto,
  UpdateCertificateDto,
  UpsertEmployeeSkillDto,
} from './dto/employee-skill.dto';
import { EmployeeSkillRepository } from './employee-skill.repository';

type EmployeeStub = {
  id: string;
  deptId: string;
  positionId: string | null;
  employeeNo: string;
  displayName: string;
};

/** 证书「即将到期」的判定阈值（天）：与前端标签、提醒窗口默认值保持一致 */
const EXPIRING_WINDOW = 30;

/** YYYY-MM-DD → UTC 零点 Date（与 @db.Date 对齐） */
const toDate = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

/** Date → YYYY-MM-DD */
const day = (value: Date | null | undefined): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

/** 今天（UTC 零点），用于计算距到期天数 */
const today = (): Date => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

const daysLeftOf = (expireDate: Date | null): number | null =>
  expireDate ? Math.round((expireDate.getTime() - today().getTime()) / 86_400_000) : null;

const statusOf = (daysLeft: number | null): CertificateStatus => {
  if (daysLeft === null) return 'PERMANENT';
  if (daysLeft < 0) return 'EXPIRED';
  if (daysLeft <= EXPIRING_WINDOW) return 'EXPIRING';
  return 'VALID';
};

const toCertificateItem = (row: EmployeeCertificate): CertificateItem => {
  const daysLeft = daysLeftOf(row.expireDate);
  return {
    id: row.id,
    certName: row.certName,
    certNo: row.certNo,
    issuer: row.issuer,
    issueDate: day(row.issueDate),
    expireDate: day(row.expireDate),
    remark: row.remark,
    daysLeft,
    status: statusOf(daysLeft),
  };
};

/**
 * 员工技能与证书用例（M1-06）。
 * - 技能录入：按「员工 + 技能」upsert，等级 1–5，自动与岗位应达等级对比给出缺口标记；
 * - 证书：增删改查 + 到期提醒（过期 / 30 / 60 / 90 天累计口径）；
 * - 数据范围：先按员工主档判定可见，再放行子表读写（rule.md §4.3）；
 * - 写操作由 HTTP 层 @Audit 记录审计。
 */
@Injectable()
export class EmployeeSkillService {
  constructor(
    private readonly repo: EmployeeSkillRepository,
    private readonly dataScope: DataScopeService,
  ) {}

  private async assertEmployee(employeeId: string, auth: RequestAuth): Promise<EmployeeStub> {
    const employee = await this.repo.findEmployee(employeeId);
    if (!employee) throw new BizException(ERRORS.EMP_NOT_FOUND);
    if (!this.dataScope.canAccessEmployee(auth.scope, employee.id, employee.deptId)) {
      throw new BizException(ERRORS.AUTH_NO_DATA_SCOPE);
    }
    return employee;
  }

  private assertDateOrder(issueDate?: string | null, expireDate?: string | null): void {
    if (issueDate && expireDate && expireDate < issueDate) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '到期日期不能早于发证日期');
    }
  }

  // ---------------- 技能 ----------------

  async listSkills(employeeId: string, auth: RequestAuth): Promise<EmployeeSkillItem[]> {
    const employee = await this.assertEmployee(employeeId, auth);
    const [rows, requirements] = await Promise.all([
      this.repo.listEmployeeSkills(employeeId),
      employee.positionId ? this.repo.positionRequirements(employee.positionId) : Promise.resolve([]),
    ]);
    const requiredMap = new Map(requirements.map((r) => [r.skillId, r.requiredLevel]));
    const assessorIds = [...new Set(rows.map((r) => r.assessedBy).filter((v): v is string => !!v))];
    const assessors = await this.repo.findUserNames(assessorIds);
    const assessorMap = new Map(assessors.map((u) => [u.id, u.displayName]));

    return rows.map((row) => {
      const levelDesc = row.skill.levels.find((l) => l.level === row.level);
      const requiredLevel = requiredMap.get(row.skillId) ?? null;
      return {
        id: row.id,
        skillId: row.skillId,
        skillCode: row.skill.code,
        skillNameZh: row.skill.nameZh,
        skillNameVi: row.skill.nameVi,
        category: row.skill.category,
        level: row.level,
        levelDescZh: levelDesc?.descZh ?? null,
        levelDescVi: levelDesc?.descVi ?? null,
        assessedAt: day(row.assessedAt),
        assessedByName: row.assessedBy ? (assessorMap.get(row.assessedBy) ?? null) : null,
        remark: row.remark,
        requiredLevel,
        gap: requiredLevel !== null && row.level < requiredLevel,
      };
    });
  }

  async upsertSkill(
    employeeId: string,
    dto: UpsertEmployeeSkillDto,
    auth: RequestAuth,
  ): Promise<EmployeeSkillItem[]> {
    await this.assertEmployee(employeeId, auth);
    const skill = await this.repo.findSkill(dto.skillId);
    if (!skill) throw new BizException(ERRORS.SYS_NOT_FOUND, '技能不存在');
    if (skill.status !== 1) throw new BizException(ERRORS.EMP_STATE_INVALID, '该技能已停用，不能评定');

    await this.repo.upsertEmployeeSkill(employeeId, dto.skillId, {
      level: dto.level,
      assessedAt: dto.assessedAt ? toDate(dto.assessedAt) : null,
      assessedBy: auth.userId,
      remark: dto.remark ?? null,
    });
    return this.listSkills(employeeId, auth);
  }

  async removeSkill(employeeId: string, id: string, auth: RequestAuth): Promise<void> {
    await this.assertEmployee(employeeId, auth);
    const count = await this.repo.deleteEmployeeSkill(id, employeeId);
    if (count === 0) throw new BizException(ERRORS.SYS_NOT_FOUND, '技能评定记录不存在');
  }

  // ---------------- 证书 ----------------

  async listCertificates(employeeId: string, auth: RequestAuth): Promise<CertificateItem[]> {
    await this.assertEmployee(employeeId, auth);
    const rows = await this.repo.listCertificates(employeeId);
    return rows.map(toCertificateItem).sort((a, b) => {
      const ad = a.expireDate ?? null;
      const bd = b.expireDate ?? null;
      if (ad === null && bd === null) return 0;
      if (ad === null) return 1;
      if (bd === null) return -1;
      return ad.localeCompare(bd);
    });
  }

  async createCertificate(
    employeeId: string,
    dto: CreateCertificateDto,
    auth: RequestAuth,
  ): Promise<CertificateItem[]> {
    await this.assertEmployee(employeeId, auth);
    this.assertDateOrder(dto.issueDate, dto.expireDate);
    await this.repo.createCertificate({
      employeeId,
      certName: dto.certName.trim(),
      certNo: dto.certNo ?? null,
      issuer: dto.issuer ?? null,
      issueDate: dto.issueDate ? toDate(dto.issueDate) : null,
      expireDate: dto.expireDate ? toDate(dto.expireDate) : null,
      remark: dto.remark ?? null,
    });
    return this.listCertificates(employeeId, auth);
  }

  async updateCertificate(
    employeeId: string,
    id: string,
    dto: UpdateCertificateDto,
    auth: RequestAuth,
  ): Promise<CertificateItem[]> {
    await this.assertEmployee(employeeId, auth);
    const existing = await this.repo.findCertificate(id, employeeId);
    if (!existing) throw new BizException(ERRORS.SYS_NOT_FOUND, '证书不存在');

    const issueDate = dto.issueDate ?? day(existing.issueDate);
    const expireDate = dto.expireDate ?? day(existing.expireDate);
    this.assertDateOrder(issueDate, expireDate);

    const data: Record<string, unknown> = {};
    if (dto.certName !== undefined) data.certName = dto.certName.trim();
    if (dto.certNo !== undefined) data.certNo = dto.certNo || null;
    if (dto.issuer !== undefined) data.issuer = dto.issuer || null;
    if (dto.issueDate !== undefined) data.issueDate = dto.issueDate ? toDate(dto.issueDate) : null;
    if (dto.expireDate !== undefined) data.expireDate = dto.expireDate ? toDate(dto.expireDate) : null;
    if (dto.remark !== undefined) data.remark = dto.remark || null;

    await this.repo.updateCertificate(id, employeeId, data);
    return this.listCertificates(employeeId, auth);
  }

  async removeCertificate(employeeId: string, id: string, auth: RequestAuth): Promise<void> {
    await this.assertEmployee(employeeId, auth);
    const count = await this.repo.deleteCertificate(id, employeeId);
    if (count === 0) throw new BizException(ERRORS.SYS_NOT_FOUND, '证书不存在');
  }

  /** 到期提醒：范围内员工、有到期日的证书，按窗口天数过滤；汇总为累计口径 */
  async expiring(query: CertificateExpiryQueryDto, auth: RequestAuth): Promise<CertificateExpiryResult> {
    const days = query.days ?? EXPIRING_WINDOW;
    const rows = await this.repo.listExpiringCertificates(
      this.dataScope.employeeWhere(auth.scope),
      query.deptId,
    );

    const summary: CertificateExpirySummary = { expired: 0, within30: 0, within60: 0, within90: 0 };
    const items: ExpiringCertificateItem[] = [];

    for (const row of rows) {
      const daysLeft = daysLeftOf(row.expireDate);
      if (daysLeft === null) continue;
      if (daysLeft < 0) summary.expired += 1;
      if (daysLeft >= 0 && daysLeft <= 30) summary.within30 += 1;
      if (daysLeft >= 0 && daysLeft <= 60) summary.within60 += 1;
      if (daysLeft >= 0 && daysLeft <= 90) summary.within90 += 1;

      if (daysLeft > days) continue;
      const base = toCertificateItem(row);
      items.push({
        ...base,
        employeeId: row.employee.id,
        employeeNo: row.employee.employeeNo,
        displayName: row.employee.displayName,
        deptNameZh: row.employee.dept?.nameZh ?? null,
        deptNameVi: row.employee.dept?.nameVi ?? null,
      });
    }

    items.sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
    return { days, summary, items };
  }
}