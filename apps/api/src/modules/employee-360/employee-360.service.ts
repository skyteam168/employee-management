import { Injectable } from '@nestjs/common';
import {
  hasPermission,
  type CertificateExpirySummary,
  type CertificateItem,
  type Employee360CertificateSection,
  type Employee360Section,
  type Employee360SkillSection,
  type Employee360View,
  type EmployeeAppraisalItem,
  type EmployeeExamItem,
  type EmployeeTalkItem,
} from '@em/shared';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { AppraisalRecordService } from '../appraisal/appraisal-record.service';
import { EmployeeSkillService } from '../employee-skill/employee-skill.service';
import { EmployeeService } from '../employee/employee.service';

/** 到期汇总的窗口（天）：与证书提醒页一致，按累计口径统计 */
const EXPIRY_WINDOWS = [30, 60, 90] as const;

/** 汇总口径与提醒页一致：withinN 为「0 ≤ daysLeft ≤ N」的累计数 */
function summarizeExpiry(items: CertificateItem[]): CertificateExpirySummary {
  const within = (days: number): number =>
    items.filter(
      (item) => item.daysLeft !== null && item.daysLeft !== undefined && item.daysLeft >= 0 && item.daysLeft <= days,
    ).length;
  return {
    expired: items.filter((item) => item.status === 'EXPIRED').length,
    within30: within(EXPIRY_WINDOWS[0]),
    within60: within(EXPIRY_WINDOWS[1]),
    within90: within(EXPIRY_WINDOWS[2]),
  };
}

/** M2 / M3 尚未落地的区块：状态固定，items 恒为空，前端按状态显示占位 */
function pendingSection<T>(): Employee360Section<T> {
  return { status: 'MODULE_PENDING', total: 0, items: [] };
}

/**
 * 员工 360 视图用例（M1-04 A 段）。
 *
 * 设计要点：
 * - 档案块复用 `EmployeeService.detail`：数据范围、字段脱敏、敏感字段审计与档案页完全一致，
 *   360 视图不另写一套取数与脱敏逻辑（rule.md §4 三层权限：功能码 ∩ 数据范围 ∩ 字段规则）；
 * - 技能 / 证书块复用 M1-06 用例：区块级按功能权限码判定，无权限返回 `FORBIDDEN` 而不是整个接口报错，
 *   前端可以显示「无权限查看」占位，其余区块照常可看；
 * - 考核 / 谈话 / 考试：M2-05 已把「考核」区块接入考核记录真实数据（只取已通过 / 申诉中）；
 *   谈话（M2-02 已落地）与考试（M3-06）仍返回 `MODULE_PENDING`，留待 M1-09 B 段接线。
 */
@Injectable()
export class Employee360Service {
  constructor(
    private readonly employeeService: EmployeeService,
    private readonly employeeSkillService: EmployeeSkillService,
    private readonly appraisalRecordService: AppraisalRecordService,
  ) {}

  async overview(employeeId: string, auth: RequestAuth): Promise<Employee360View> {
    // 先取档案：不存在 → EMP_NOT_FOUND，超出数据范围 → AUTH_NO_DATA_SCOPE（由 detail 统一抛出）
    const profile = await this.employeeService.detail(employeeId, auth);

    const [skills, certificates, appraisals] = await Promise.all([
      this.skills(employeeId, auth),
      this.certificates(employeeId, auth),
      this.appraisals(employeeId, auth),
    ]);

    return {
      profile,
      skills,
      certificates,
      talks: pendingSection<EmployeeTalkItem>(),
      appraisals,
      exams: pendingSection<EmployeeExamItem>(),
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * 考核结果区块（M2-05）：只取已通过 / 申诉中，最近 5 条；
   * 无考核查看权限返回 FORBIDDEN，不影响其它区块。
   */
  private async appraisals(
    employeeId: string,
    auth: RequestAuth,
  ): Promise<Employee360Section<EmployeeAppraisalItem>> {
    if (!hasPermission(auth.permissions, PERM.APPRAISAL_RECORD_READ)) {
      return { status: 'FORBIDDEN', total: 0, items: [] };
    }
    const { total, items } = await this.appraisalRecordService.listByEmployee(auth, employeeId, 5);
    return { status: 'READY', total, items };
  }

  private async skills(employeeId: string, auth: RequestAuth): Promise<Employee360SkillSection> {
    if (!hasPermission(auth.permissions, PERM.SKILL_READ)) {
      return { status: 'FORBIDDEN', total: 0, items: [], gapCount: 0, requiredCount: 0 };
    }
    // listSkills 内部再次校验员工存在与数据范围，越权同样在这里被拦截
    const items = await this.employeeSkillService.listSkills(employeeId, auth);
    return {
      status: 'READY',
      total: items.length,
      items,
      gapCount: items.filter((item) => item.gap).length,
      requiredCount: items.filter((item) => item.requiredLevel !== null).length,
    };
  }

  private async certificates(
    employeeId: string,
    auth: RequestAuth,
  ): Promise<Employee360CertificateSection> {
    const emptySummary: CertificateExpirySummary = { expired: 0, within30: 0, within60: 0, within90: 0 };
    if (!hasPermission(auth.permissions, PERM.CERT_READ)) {
      return { status: 'FORBIDDEN', total: 0, items: [], summary: emptySummary };
    }
    const items = await this.employeeSkillService.listCertificates(employeeId, auth);
    return { status: 'READY', total: items.length, items, summary: summarizeExpiry(items) };
  }
}