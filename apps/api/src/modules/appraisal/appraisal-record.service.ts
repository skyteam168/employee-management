import { Injectable } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import type {
  AppraisalEventItem,
  AppraisalEventType,
  AppraisalLatestItem,
  AppraisalRecordDetail,
  AppraisalRecordListItem,
  AppraisalRecordStatus,
  AppraisalRecordSummary,
  AppraisalScoreItem,
  EmployeeAppraisalItem,
  PageResult,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import type {
  AppraisalRecordQueryDto,
  AppraisalScoreDto,
  AppealAppraisalRecordDto,
  CreateAppraisalRecordDto,
  ResolveAppealDto,
  ReviewAppraisalRecordDto,
  UpdateAppraisalRecordDto,
} from './dto/appraisal-record.dto';
import {
  buildAppraisalDistribution,
  type AppraisalDistributionGroupBy,
  type AppraisalDistributionResult,
} from './appraisal-distribution.util';
import {
  AppraisalRecordRepository,
  type AppraisalListFilter,
  type AppraisalRecordDetailRow,
  type AppraisalRecordRow,
  type AppraisalTemplateRow,
  type EventWriteData,
  type RecordWriteData,
  type ScoreWriteData,
} from './appraisal-record.repository';

/** 两位小数，消掉 0.1 + 0.2 这种浮点噪声 */
const round2 = (value: number): number => Number(Number(value).toFixed(2));

/** 可编辑状态：草稿与已驳回（驳回后允许修改重提） */
const EDITABLE: AppraisalRecordStatus[] = ['DRAFT', 'REJECTED'];

/**
 * 员工档案里的「考核结果」：已通过 + 申诉中（M2-05）。
 * 草稿 / 待复核 / 已驳回不是最终结果，不进档案与 360 视图。
 */
const RESULT_STATUSES: AppraisalRecordStatus[] = ['APPROVED', 'APPEALING'];

/**
 * 车间考核录入（M2-04）。
 * - 录入：选员工 + 启用中模板 + 考核期间 + 逐指标得分，服务端算加权总分与等级并快照；
 * - 复核：待复核 → 已通过 / 已驳回；
 * - 申诉：已通过 → 申诉中 → 维持 / 改判（回到已通过）；
 * - 数据范围按被考核员工部门 + 本人，越权与不存在统一 404。
 */
@Injectable()
export class AppraisalRecordService {
  constructor(
    private readonly repo: AppraisalRecordRepository,
    private readonly dataScope: DataScopeService,
  ) {}

  async list(auth: RequestAuth, query: AppraisalRecordQueryDto): Promise<PageResult<AppraisalRecordListItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const { items, total } = await this.repo.page(this.toFilter(auth, query), page, pageSize);
    return { items: items.map((row) => this.toListItem(row)), total, page, pageSize };
  }

  /**
   * M6-21 P1-⑥⑦⑭：考核分布统计（MCP `appraisal.distribution` 用）。
   * - deptId 按「部门子树」语义（path 前缀），与考试统计一致；
   * - 同员工同期间多条生效记录只取最新一条，其余进 dataQuality.duplicates；
   * - coverage 分母 = 同筛选条件下的在职员工。
   */
  async distribution(
    auth: RequestAuth,
    query: AppraisalRecordQueryDto,
    options: { groupBy: AppraisalDistributionGroupBy; effectiveStatuses?: AppraisalRecordStatus[] },
  ): Promise<AppraisalDistributionResult> {
    const filter = this.toFilter(auth, query);
    let deptPathPrefix: string | undefined;
    if (query.deptId) {
      const path = await this.repo.findDeptPath(query.deptId);
      if (!path) throw new BizException(ERRORS.ORG_NOT_FOUND, `dept ${query.deptId}`);
      deptPathPrefix = path;
      filter.deptPathPrefix = path;
      filter.deptId = undefined;
    }
    const effectiveStatuses = options.effectiveStatuses ?? (['APPROVED', 'APPEALING'] as AppraisalRecordStatus[]);
    const [rows, employees] = await Promise.all([
      this.repo.findDistributionRows(filter),
      this.repo.findScopeEmployees(auth.scope, deptPathPrefix),
    ]);

    const labelIds = new Set<string>();
    const collect = (row: { deptId: string | null; departmentId: string | null; teamId: string | null }) => {
      if (options.groupBy === 'dept') {
        const id = row.departmentId ?? row.deptId;
        if (id) labelIds.add(id);
      } else if (options.groupBy === 'team' && row.teamId) {
        labelIds.add(row.teamId);
      }
    };
    rows.forEach(collect);
    employees.forEach(collect);

    const groupLabels = await this.repo.findDeptLabels([...labelIds]);
    return buildAppraisalDistribution({
      rows,
      employees,
      groupBy: options.groupBy,
      effectiveStatuses,
      groupLabels,
      gradeOrder: ['A', 'B', 'C', 'D'],
    });
  }

  async summary(auth: RequestAuth, query: AppraisalRecordQueryDto): Promise<AppraisalRecordSummary> {
    const base = await this.repo.summary(this.toFilter(auth, query));
    return {
      total: base.total,
      draft: base.byStatus.DRAFT ?? 0,
      submitted: base.byStatus.SUBMITTED ?? 0,
      approved: base.byStatus.APPROVED ?? 0,
      rejected: base.byStatus.REJECTED ?? 0,
      appealing: base.byStatus.APPEALING ?? 0,
      avgScore: round2(base.avgScore),
    };
  }

  /**
   * 员工档案 / 360 视图：该员工最近 limit 条考核结果（M2-05）。
   * 只返回 APPROVED / APPEALING；数据范围由仓库强制拼装，越权员工查不到。
   */
  async listByEmployee(
    auth: RequestAuth,
    employeeId: string,
    limit = 5,
  ): Promise<{ total: number; items: EmployeeAppraisalItem[] }> {
    const take = Math.min(Math.max(limit, 1), 20);
    const { items, total } = await this.repo.pageEmployeeResults(
      employeeId,
      RESULT_STATUSES,
      auth.scope,
      take,
    );
    return { total, items: items.map((row) => this.toEmployeeAppraisalItem(row)) };
  }

  /**
   * 员工列表「最近考核」批量取数（M2-05）：每个员工最多一条。
   * 数据范围外、无考核结果的员工不返回，前端按 employeeId 合并。
   */
  async latestByEmployees(auth: RequestAuth, employeeIds: string[]): Promise<AppraisalLatestItem[]> {
    const rows = await this.repo.latestEmployeeResults(employeeIds, RESULT_STATUSES, auth.scope);
    return rows.map((row) => ({
      employeeId: row.employeeId,
      recordId: row.id,
      code: row.code,
      period: this.periodLabel(row.periodStart, row.periodEnd),
      periodStart: this.formatDate(row.periodStart),
      periodEnd: this.formatDate(row.periodEnd),
      totalScore: Number(row.totalScore),
      maxScore: Number(row.maxScore),
      gradeLevel: row.gradeLevel,
      gradeNameZh: row.gradeNameZh,
      gradeNameVi: row.gradeNameVi,
      gradeNameEn: row.gradeNameEn,
      status: row.status,
      templateNameZh: row.templateNameZh,
      templateNameVi: row.templateNameVi,
      templateNameEn: row.templateNameEn,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    }));
  }

  async detail(auth: RequestAuth, id: string): Promise<AppraisalRecordDetail> {
    const row = await this.repo.findDetail(id, auth.scope);
    if (!row) throw new BizException(ERRORS.APPRAISAL_NOT_FOUND, `appraisal ${id}`);
    return this.toDetail(row);
  }

  async create(auth: RequestAuth, dto: CreateAppraisalRecordDto): Promise<AppraisalRecordDetail> {
    const employee = await this.assertEmployeeInScope(auth, dto.employeeId);
    const template = await this.assertTemplate(dto.templateId);
    const data = this.buildWriteData(auth, dto, employee, template);

    const created = await this.repo.create(data, {
      type: 'CREATE',
      toStatus: 'DRAFT',
      actorId: auth.userId,
      actorName: auth.displayName,
      comment: '新建考核记录',
    });
    if (!dto.submit) return this.toDetail(created);
    return this.submit(auth, created.id, created.version);
  }

  async update(auth: RequestAuth, id: string, dto: UpdateAppraisalRecordDto): Promise<AppraisalRecordDetail> {
    const existing = await this.findForWrite(auth, id);
    this.assertEditable(existing, 'update');

    const employee = await this.assertEmployeeInScope(auth, dto.employeeId);
    const template = await this.assertTemplate(dto.templateId);
    const data = this.buildWriteData(auth, dto, employee, template);

    const updated = await this.repo.update(id, dto.version, data, {
      type: 'UPDATE',
      fromStatus: existing.status,
      toStatus: existing.status,
      actorId: auth.userId,
      actorName: auth.displayName,
      comment: '编辑考核记录',
    });
    if (!updated) throw new BizException(ERRORS.SYS_CONFLICT, `appraisal ${id} version=${dto.version}`);
    return dto.submit ? this.submit(auth, id, updated.version) : this.toDetail(updated);
  }

  /** 提交复核：草稿 / 已驳回 → 待复核 */
  async submit(auth: RequestAuth, id: string, version: number): Promise<AppraisalRecordDetail> {
    const existing = await this.findForWrite(auth, id);
    this.assertEditable(existing, 'submit');

    const updated = await this.repo.transition(
      id,
      version,
      {
        status: 'SUBMITTED',
        submittedAt: new Date(),
        submittedById: auth.userId,
        submittedBy: auth.displayName,
      },
      {
        type: 'SUBMIT',
        fromStatus: existing.status,
        toStatus: 'SUBMITTED',
        actorId: auth.userId,
        actorName: auth.displayName,
        comment: '提交复核',
      },
    );
    if (!updated) throw new BizException(ERRORS.SYS_CONFLICT, `appraisal ${id} version=${version}`);
    return this.toDetail(updated);
  }

  /** 复核：待复核 → 已通过 / 已驳回 */
  async review(auth: RequestAuth, id: string, dto: ReviewAppraisalRecordDto): Promise<AppraisalRecordDetail> {
    const existing = await this.findForWrite(auth, id);
    if (existing.status !== 'SUBMITTED') {
      throw new BizException(ERRORS.APPRAISAL_STATUS_INVALID, `status=${existing.status}`);
    }
    // 内控：录入人不得复核自己录入的记录（超级管理员除外，便于演示环境闭环）
    if (existing.appraiserId && existing.appraiserId === auth.userId && !this.isSuperAdmin(auth)) {
      throw new BizException(ERRORS.APPRAISAL_REVIEWER_INVALID, `reviewer=${auth.userId}`);
    }

    const approved = dto.decision === 'APPROVE';
    const updated = await this.repo.transition(
      id,
      dto.version,
      {
        status: approved ? 'APPROVED' : 'REJECTED',
        reviewedAt: new Date(),
        reviewerId: auth.userId,
        reviewerName: auth.displayName,
        reviewComment: dto.comment ?? null,
      },
      {
        type: approved ? 'APPROVE' : 'REJECT',
        fromStatus: 'SUBMITTED',
        toStatus: approved ? 'APPROVED' : 'REJECTED',
        actorId: auth.userId,
        actorName: auth.displayName,
        comment: dto.comment ?? (approved ? '复核通过' : '复核驳回'),
      },
    );
    if (!updated) throw new BizException(ERRORS.SYS_CONFLICT, `appraisal ${id} version=${dto.version}`);
    return this.toDetail(updated);
  }

  /** 发起申诉：已通过 → 申诉中 */
  async appeal(auth: RequestAuth, id: string, dto: AppealAppraisalRecordDto): Promise<AppraisalRecordDetail> {
    const existing = await this.findForWrite(auth, id);
    if (existing.status !== 'APPROVED') {
      throw new BizException(ERRORS.APPRAISAL_APPEAL_INVALID, `status=${existing.status}`);
    }

    const updated = await this.repo.transition(
      id,
      dto.version,
      {
        status: 'APPEALING',
        appealReason: dto.reason,
        appealedAt: new Date(),
        appealedById: auth.userId,
        appealedBy: auth.displayName,
        appealResult: null,
        appealComment: null,
        appealResolvedAt: null,
        appealResolvedById: null,
        appealResolvedBy: null,
      },
      {
        type: 'APPEAL',
        fromStatus: 'APPROVED',
        toStatus: 'APPEALING',
        actorId: auth.userId,
        actorName: auth.displayName,
        comment: dto.reason,
      },
    );
    if (!updated) throw new BizException(ERRORS.SYS_CONFLICT, `appraisal ${id} version=${dto.version}`);
    return this.toDetail(updated);
  }

  /** 撤回申诉：申诉中 → 已通过（保留申诉理由，便于回溯） */
  async withdrawAppeal(auth: RequestAuth, id: string, version: number): Promise<AppraisalRecordDetail> {
    const existing = await this.findForWrite(auth, id);
    if (existing.status !== 'APPEALING') {
      throw new BizException(ERRORS.APPRAISAL_APPEAL_INVALID, `status=${existing.status}`);
    }
    this.assertAppealActor(auth, existing);

    const updated = await this.repo.transition(
      id,
      version,
      {
        status: 'APPROVED',
        appealResult: null,
        appealResolvedAt: new Date(),
        appealResolvedById: auth.userId,
        appealResolvedBy: auth.displayName,
        appealComment: '申诉人撤回',
      },
      {
        type: 'APPEAL_WITHDRAW',
        fromStatus: 'APPEALING',
        toStatus: 'APPROVED',
        actorId: auth.userId,
        actorName: auth.displayName,
        comment: '申诉人撤回申诉',
      },
    );
    if (!updated) throw new BizException(ERRORS.SYS_CONFLICT, `appraisal ${id} version=${version}`);
    return this.toDetail(updated);
  }

  /** 申诉处理：维持原结果 / 改判（改判需给出新总分，服务端按模板区间重算等级） */
  async resolveAppeal(auth: RequestAuth, id: string, dto: ResolveAppealDto): Promise<AppraisalRecordDetail> {
    const existing = await this.findForWrite(auth, id);
    if (existing.status !== 'APPEALING') {
      throw new BizException(ERRORS.APPRAISAL_APPEAL_INVALID, `status=${existing.status}`);
    }

    const adjust = dto.decision === 'ADJUST';
    let totalScore = Number(existing.totalScore);
    let gradeLevel = existing.gradeLevel;
    let gradeNameZh = existing.gradeNameZh;
    let gradeNameVi = existing.gradeNameVi;
    let gradeNameEn = existing.gradeNameEn;

    if (adjust) {
      if (dto.adjustedScore === undefined) {
        throw new BizException(ERRORS.APPRAISAL_SCORE_INVALID, 'adjustedScore required');
      }
      const maxScore = Number(existing.maxScore);
      if (dto.adjustedScore < 0 || dto.adjustedScore > maxScore) {
        throw new BizException(ERRORS.APPRAISAL_SCORE_INVALID, `adjustedScore=${dto.adjustedScore}`);
      }
      const template = await this.repo.findTemplate(existing.templateId);
      if (!template) throw new BizException(ERRORS.APPRAISAL_TEMPLATE_NOT_FOUND, existing.templateId);
      totalScore = round2(dto.adjustedScore);
      const grade = this.matchGrade(template, totalScore);
      gradeLevel = grade?.level ?? null;
      gradeNameZh = grade?.nameZh ?? null;
      gradeNameVi = grade?.nameVi ?? null;
      gradeNameEn = grade?.nameEn ?? null;
    }

    const before = Number(existing.totalScore);
    const updated = await this.repo.transition(
      id,
      dto.version,
      {
        status: 'APPROVED',
        totalScore,
        gradeLevel,
        gradeNameZh,
        gradeNameVi,
        gradeNameEn,
        appealResult: adjust ? 'ADJUST' : 'MAINTAIN',
        appealComment: dto.comment ?? null,
        appealResolvedAt: new Date(),
        appealResolvedById: auth.userId,
        appealResolvedBy: auth.displayName,
      },
      {
        type: adjust ? 'APPEAL_ADJUST' : 'APPEAL_MAINTAIN',
        fromStatus: 'APPEALING',
        toStatus: 'APPROVED',
        actorId: auth.userId,
        actorName: auth.displayName,
        comment: dto.comment ?? (adjust ? '申诉改判' : '维持原结果'),
        scoreBefore: before,
        scoreAfter: totalScore,
      },
    );
    if (!updated) throw new BizException(ERRORS.SYS_CONFLICT, `appraisal ${id} version=${dto.version}`);
    return this.toDetail(updated);
  }

  /** 删除：仅草稿/已驳回，软删 */
  async remove(auth: RequestAuth, id: string, version: number): Promise<{ ok: true }> {
    const existing = await this.findForWrite(auth, id);
    this.assertEditable(existing, 'delete');

    const updated = await this.repo.transition(
      id,
      version,
      { deletedAt: new Date() },
      {
        type: 'DELETE',
        fromStatus: existing.status,
        toStatus: null,
        actorId: auth.userId,
        actorName: auth.displayName,
        comment: '删除考核记录',
      },
    );
    if (!updated) throw new BizException(ERRORS.SYS_CONFLICT, `appraisal ${id} version=${version}`);
    return { ok: true };
  }

  // ---------- 内部 ----------

  private toFilter(auth: RequestAuth, query: AppraisalRecordQueryDto): AppraisalListFilter {
    return {
      keyword: query.keyword,
      status: query.status,
      employeeId: query.employeeId,
      deptId: query.deptId,
      templateId: query.templateId,
      from: query.from ? this.parseDate(query.from) : undefined,
      to: query.to ? this.parseDate(query.to) : undefined,
      scope: auth.scope,
    };
  }

  private async findForWrite(auth: RequestAuth, id: string): Promise<AppraisalRecordDetailRow> {
    const row = await this.repo.findDetail(id, auth.scope);
    if (!row) throw new BizException(ERRORS.APPRAISAL_NOT_FOUND, `appraisal ${id}`);
    return row;
  }

  private assertEditable(record: AppraisalRecordDetailRow, action: string): void {
    if (!EDITABLE.includes(record.status)) {
      throw new BizException(ERRORS.APPRAISAL_STATUS_INVALID, `${action}: status=${record.status}`);
    }
  }

  private async assertEmployeeInScope(auth: RequestAuth, employeeId: string) {
    const employee = await this.repo.findEmployee(employeeId);
    if (!employee || !this.dataScope.canAccessEmployee(auth.scope, employee.id, employee.deptId)) {
      throw new BizException(ERRORS.EMP_NOT_FOUND, `employee ${employeeId}`);
    }
    return employee;
  }

  private async assertTemplate(templateId: string): Promise<AppraisalTemplateRow> {
    const template = await this.repo.findTemplate(templateId);
    if (!template) throw new BizException(ERRORS.APPRAISAL_TEMPLATE_NOT_FOUND, `template ${templateId}`);
    if (template.status !== 'ACTIVE') {
      throw new BizException(ERRORS.APPRAISAL_TEMPLATE_INACTIVE, `template ${templateId} status=${template.status}`);
    }
    if (template.indicators.length === 0 || template.grades.length === 0) {
      throw new BizException(ERRORS.APPRAISAL_TEMPLATE_NOT_FOUND, `template ${templateId} has no structure`);
    }
    return template;
  }

  private assertAppealActor(auth: RequestAuth, record: AppraisalRecordDetailRow): void {
    // 被考核人本人，或持有复核权的管理员代撤回
    const isSelf = auth.employeeId != null && auth.employeeId === record.employeeId;
    if (!isSelf && !this.canReview(auth)) {
      throw new BizException(ERRORS.APPRAISAL_APPEAL_INVALID, `withdraw by ${auth.userId}`);
    }
  }

  private canReview(auth: RequestAuth): boolean {
    return auth.permissions.includes('appraisal:record:review');
  }

  private isSuperAdmin(auth: RequestAuth): boolean {
    return auth.roles.some((role) => role.code === 'SUPER_ADMIN');
  }

  /** 校验得分并组装写入数据：指标必须全覆盖、单项不超满分，总分与等级服务端算 */
  private buildWriteData(
    auth: RequestAuth,
    dto: CreateAppraisalRecordDto | UpdateAppraisalRecordDto,
    employee: { id: string; deptId: string },
    template: AppraisalTemplateRow,
  ): RecordWriteData {
    const periodStart = this.parseDate(dto.periodStart);
    const periodEnd = this.parseDate(dto.periodEnd);
    if (periodStart.getTime() > periodEnd.getTime()) {
      throw new BizException(ERRORS.APPRAISAL_PERIOD_INVALID, `${dto.periodStart}~${dto.periodEnd}`);
    }

    const inputMap = new Map<string, AppraisalScoreDto>();
    for (const item of dto.scores) {
      if (inputMap.has(item.indicatorId)) {
        throw new BizException(ERRORS.APPRAISAL_SCORE_INVALID, `duplicated indicator ${item.indicatorId}`);
      }
      inputMap.set(item.indicatorId, item);
    }
    if (inputMap.size !== template.indicators.length) {
      throw new BizException(
        ERRORS.APPRAISAL_SCORE_INVALID,
        `scores=${inputMap.size}, indicators=${template.indicators.length}`,
      );
    }

    const maxScore = Number(template.maxScore);
    const scores: ScoreWriteData[] = template.indicators.map((indicator, index) => {
      const input = inputMap.get(indicator.id);
      if (!input) {
        throw new BizException(ERRORS.APPRAISAL_SCORE_INVALID, `missing indicator ${indicator.id}`);
      }
      const indicatorMax = Number(indicator.maxScore);
      const score = round2(input.score);
      if (score < 0 || score > indicatorMax) {
        throw new BizException(
          ERRORS.APPRAISAL_SCORE_INVALID,
          `indicator ${indicator.id} score=${score}, max=${indicatorMax}`,
        );
      }
      return {
        indicatorId: indicator.id,
        nameZh: indicator.nameZh,
        nameVi: indicator.nameVi,
        nameEn: indicator.nameEn ?? null,
        weight: Number(indicator.weight),
        maxScore: indicatorMax,
        score,
        sortOrder: indicator.sortOrder ?? index,
        remark: input.remark ?? null,
      };
    });

    const totalScore = this.computeTotal(scores, maxScore);
    const grade = this.matchGrade(template, totalScore);
    if (!grade) {
      throw new BizException(ERRORS.APPRAISAL_GRADE_NOT_MATCHED, `total=${totalScore}`);
    }

    return {
      employeeId: employee.id,
      deptId: employee.deptId,
      templateId: template.id,
      templateCode: template.code,
      templateNameZh: template.nameZh,
      templateNameVi: template.nameVi,
      templateNameEn: template.nameEn ?? null,
      periodStart,
      periodEnd,
      totalScore,
      maxScore: round2(maxScore),
      gradeLevel: grade.level,
      gradeNameZh: grade.nameZh,
      gradeNameVi: grade.nameVi,
      gradeNameEn: grade.nameEn ?? null,
      appraiserId: auth.userId,
      appraiserName: auth.displayName,
      remark: dto.remark ?? null,
      scores,
    };
  }

  /**
   * 加权总分：Σ(指标得分 ÷ 指标满分 × 权重) 得到百分制加权分，再按模板满分折算。
   * 例：指标满分 50/30/20、权重 50/30/20，全部满分 → 100；模板满分 100 → 100。
   */
  private computeTotal(scores: ScoreWriteData[], maxScore: number): number {
    const weighted = scores.reduce((sum, item) => {
      if (item.maxScore <= 0) return sum;
      return sum + (item.score / item.maxScore) * item.weight;
    }, 0);
    return round2((weighted * maxScore) / 100);
  }

  private matchGrade(
    template: AppraisalTemplateRow,
    totalScore: number,
  ): AppraisalTemplateRow['grades'][number] | null {
    return (
      template.grades.find(
        (grade) => totalScore >= Number(grade.minScore) && totalScore <= Number(grade.maxScore),
      ) ?? null
    );
  }

  /** 员工档案视图的考核结果（M2-05）：字段口径与列表项一致，只保留档案需要的部分 */
  private toEmployeeAppraisalItem(row: AppraisalRecordRow): EmployeeAppraisalItem {
    return {
      id: row.id,
      code: row.code,
      period: this.periodLabel(row.periodStart, row.periodEnd),
      periodStart: this.formatDate(row.periodStart),
      periodEnd: this.formatDate(row.periodEnd),
      score: Number(row.totalScore),
      maxScore: Number(row.maxScore),
      grade: row.gradeLevel,
      gradeNameZh: row.gradeNameZh,
      gradeNameVi: row.gradeNameVi,
      gradeNameEn: row.gradeNameEn,
      status: row.status,
      templateNameZh: row.templateNameZh,
      templateNameVi: row.templateNameVi,
      templateNameEn: row.templateNameEn,
      assessedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      assessorName: row.appraiserName,
      reviewerName: row.reviewerName,
      remark: row.remark,
    };
  }

  /** 期间展示串：同月为 YYYY-MM，跨月为 START ~ END */
  private periodLabel(start: Date, end: Date): string {
    const startText = this.formatDate(start);
    const endText = this.formatDate(end);
    return startText.slice(0, 7) === endText.slice(0, 7)
      ? startText.slice(0, 7)
      : `${startText} ~ ${endText}`;
  }

  private toListItem(row: AppraisalRecordRow): AppraisalRecordListItem {
    return {
      id: row.id,
      code: row.code,
      employeeId: row.employeeId,
      employeeNo: row.employee.employeeNo,
      employeeName: row.employee.displayName,
      deptId: row.deptId ?? row.employee.deptId,
      deptNameZh: row.employee.dept?.nameZh ?? null,
      deptNameVi: row.employee.dept?.nameVi ?? null,
      deptNameEn: row.employee.dept?.nameEn ?? null,
      templateId: row.templateId,
      templateCode: row.templateCode,
      templateNameZh: row.templateNameZh,
      templateNameVi: row.templateNameVi,
      templateNameEn: row.templateNameEn,
      periodStart: this.formatDate(row.periodStart),
      periodEnd: this.formatDate(row.periodEnd),
      totalScore: Number(row.totalScore),
      maxScore: Number(row.maxScore),
      gradeLevel: row.gradeLevel,
      gradeNameZh: row.gradeNameZh,
      gradeNameVi: row.gradeNameVi,
      gradeNameEn: row.gradeNameEn,
      status: row.status,
      appraiserName: row.appraiserName,
      submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      reviewerName: row.reviewerName,
      appealedAt: row.appealedAt ? row.appealedAt.toISOString() : null,
      updatedAt: row.updatedAt.toISOString(),
      version: row.version,
    };
  }

  private toDetail(row: AppraisalRecordDetailRow): AppraisalRecordDetail {
    const scores: AppraisalScoreItem[] = row.scores.map((item) => ({
      id: item.id,
      indicatorId: item.indicatorId,
      nameZh: item.nameZh,
      nameVi: item.nameVi,
      nameEn: item.nameEn,
      weight: Number(item.weight),
      maxScore: Number(item.maxScore),
      score: Number(item.score),
      sortOrder: item.sortOrder,
      remark: item.remark,
    }));
    const events: AppraisalEventItem[] = row.events.map((event) => ({
      id: event.id,
      type: event.type as AppraisalEventType,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      actorId: event.actorId,
      actorName: event.actorName,
      comment: event.comment,
      scoreBefore: event.scoreBefore === null ? null : Number(event.scoreBefore),
      scoreAfter: event.scoreAfter === null ? null : Number(event.scoreAfter),
      createdAt: event.createdAt.toISOString(),
    }));

    return {
      ...this.toListItem(row),
      reviewComment: row.reviewComment,
      appealReason: row.appealReason,
      appealResult: (row.appealResult as AppraisalRecordDetail['appealResult']) ?? null,
      appealComment: row.appealComment,
      appealResolvedAt: row.appealResolvedAt ? row.appealResolvedAt.toISOString() : null,
      appealResolvedBy: row.appealResolvedBy,
      remark: row.remark,
      scores,
      events,
    };
  }

  /** YYYY-MM-DD → UTC 零点（业务日期只到日精度，避免时区偏移一天） */
  private parseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private formatDate(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}