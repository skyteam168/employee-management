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
import { ExamAttemptService } from '../exam/exam-attempt.service';
import { TalkService } from '../talk/talk.service';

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

/** 每块最多返回的条数（与考核块一致；total 仍为全量） */
const SECTION_LIMIT = 5;

/**
 * 员工 360 视图用例（M1-04 A 段 / M1-09 B 段）。
 *
 * 设计要点：
 * - 档案块复用 `EmployeeService.detail`：数据范围、字段脱敏、敏感字段审计与档案页完全一致，
 *   360 视图不另写一套取数与脱敏逻辑（rule.md §4 三层权限：功能码 ∩ 数据范围 ∩ 字段规则）；
 * - 技能 / 证书块复用 M1-06 用例：区块级按功能权限码判定，无权限返回 `FORBIDDEN` 而不是整个接口报错，
 *   前端可以显示「无权限查看」占位，其余区块照常可看；
 * - 考核块（M2-05）：只取已通过 / 申诉中，最近 5 条；
 * - 谈话块（M1-09）：复用 `TalkService.list`，保密級别遮蔽、数据范围、三语类型标签与 `/talks` 页同口径，正文永不进 360；
 * - 考试块（M1-09）：只取 `publishedAt` 非空成绩（与员工端「我的考试」同口径），未发布条数走 `pendingCount`。
 */
@Injectable()
export class Employee360Service {
  constructor(
    private readonly employeeService: EmployeeService,
    private readonly employeeSkillService: EmployeeSkillService,
    private readonly appraisalRecordService: AppraisalRecordService,
    private readonly talkService: TalkService,
    private readonly examAttemptService: ExamAttemptService,
  ) {}

  async overview(employeeId: string, auth: RequestAuth): Promise<Employee360View> {
    // 先取档案：不存在 → EMP_NOT_FOUND，超出数据范围 → AUTH_NO_DATA_SCOPE（由 detail 统一抛出）
    const profile = await this.employeeService.detail(employeeId, auth);

    const [skills, certificates, appraisals, talks, exams] = await Promise.all([
      this.skills(employeeId, auth),
      this.certificates(employeeId, auth),
      this.appraisals(employeeId, auth),
      this.talks(employeeId, auth),
      this.exams(employeeId, auth),
    ]);

    return {
      profile,
      skills,
      certificates,
      talks,
      appraisals,
      exams,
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

  /**
   * 谈话区块（M1-09）：复用 `TalkService.list`，与 `/talks` 页完全同口径——
   * 数据范围、保密級别遮蔽（CONFIDENTIAL 无敏感权限时 contentRestricted=true）、
   * 三语类型标签都由谈话模块统一给出；360 不返回正文与附件，不另写一套规则。
   */
  private async talks(
    employeeId: string,
    auth: RequestAuth,
  ): Promise<Employee360Section<EmployeeTalkItem>> {
    if (!hasPermission(auth.permissions, PERM.TALK_READ)) {
      return { status: 'FORBIDDEN', total: 0, items: [] };
    }
    const { total, items } = await this.talkService.list(auth, {
      page: 1,
      pageSize: SECTION_LIMIT,
      employeeId,
    });
    return {
      status: 'READY',
      total,
      items: items.map((item) => ({
        id: item.id,
        talkAt: item.talkAt,
        type: item.type,
        typeLabelZh: item.typeLabelZh,
        typeLabelVi: item.typeLabelVi,
        typeLabelEn: item.typeLabelEn ?? null,
        topic: item.topic,
        contentRestricted: item.contentRestricted,
        secrecy: item.secrecy,
        talkerName: item.talkerName ?? null,
        deptNameZh: item.deptNameZh ?? null,
        deptNameVi: item.deptNameVi ?? null,
        participantCount: item.participantCount,
        attachmentCount: item.attachmentCount,
        version: item.version,
        createdAt: item.createdAt,
      })),
    };
  }

  /**
   * 考试区块（M1-09）：只取已发布成绩（与员工端「我的考试」同口径），最近 {@link SECTION_LIMIT} 条；
   * 未发布条数走 `pendingCount`，只给数量不给分数，避免 360 成为绕过「成绩发布」控制点的旁路。
   */
  private async exams(
    employeeId: string,
    auth: RequestAuth,
  ): Promise<Employee360Section<EmployeeExamItem>> {
    if (!hasPermission(auth.permissions, PERM.EXAM_ATTEMPT_READ)) {
      return { status: 'FORBIDDEN', total: 0, items: [], pendingCount: 0 };
    }
    const { total, items, pendingCount } = await this.examAttemptService.publishedResultsOf(
      employeeId,
      SECTION_LIMIT,
    );
    return { status: 'READY', total, items, pendingCount };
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