import { Injectable, Logger } from '@nestjs/common';
import {
  ELECTION_CANDIDATE_MAX_PAGE_SIZE,
  ELECTION_MAX_EXPORT_ROWS,
  ERRORS,
  type ElectionCandidatePage,
  type ElectionCandidateRow,
  type ElectionDetail,
  type ElectionFailReason,
  type ElectionListPage,
  type ElectionListItem,
  type ElectionRule,
  type ElectionScreeningSummary,
  type ElectionStatus,
} from '@em/shared';
import type { RequestAuth } from '../../core/context/auth-context';
import { BizException } from '../../common/exceptions/biz.exception';
import { ElectionRepository, type CandidateScope } from './election.repository';
import {
  combineReasons,
  defaultRules,
  evaluateAppraisal,
  evaluateExam,
  evaluateSeniority,
  evaluateSkill,
  normalizeRules,
  pickRule,
  round2,
  sortRules,
  type AppraisalSample,
} from './election-eligibility.util';
import type {
  CandidateExportQueryDto,
  CandidateQueryDto,
  ElectionCreateDto,
  ElectionListQueryDto,
  ElectionRulesDto,
  ElectionUpdateDto,
} from './dto/election.dto';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const CSV_HEADERS: Record<'zh-CN' | 'vi-VN' | 'en-US', string[]> = {
  'zh-CN': [
    '工号',
    '姓名',
    '车间/部门',
    '班组',
    '岗位',
    '资格结果',
    '淘汰原因',
    '工龄(月)',
    '最近考核等级',
    '考核均分率(%)',
    '考试场次',
    '考试得分率(%)',
    '考试通过率(%)',
    '技能等级',
    '岗位要求等级',
  ],
  'vi-VN': [
    'Mã NV',
    'Họ tên',
    'Xưởng/Bộ phận',
    'Tổ',
    'Vị trí',
    'Kết quả tư cách',
    'Lý do loại',
    'Thâm niên (tháng)',
    'Xếp loại đánh giá',
    'Điểm đánh giá TB (%)',
    'Số lần thi',
    'Tỷ lệ điểm thi (%)',
    'Tỷ lệ đạt (%)',
    'Cấp kỹ năng',
    'Cấp yêu cầu',
  ],
  'en-US': [
    'Employee No',
    'Name',
    'Workshop/Dept',
    'Team',
    'Position',
    'Eligibility',
    'Disqualify reasons',
    'Seniority (months)',
    'Recent appraisal grades',
    'Appraisal score rate (%)',
    'Exam attempts',
    'Exam score rate (%)',
    'Exam pass rate (%)',
    'Skill level',
    'Required level',
  ],
};

const RESULT_TEXT: Record<'zh-CN' | 'vi-VN' | 'en-US', [string, string]> = {
  'zh-CN': ['通过', '淘汰'],
  'vi-VN': ['Đạt', 'Loại'],
  'en-US': ['Eligible', 'Ineligible'],
};

/**
 * 评选资格门槛（M4-04）。
 * 批次 CRUD / 4 条规则保存 / 资格筛查（落库快照）/ 候选池分页 / 统计 / 导出。
 * 筛查口径见 docs/M4-04评选资格门槛设计方案.md §3；判定本身是纯函数（election-eligibility.util.ts）。
 */
@Injectable()
export class ElectionService {
  private readonly logger = new Logger(ElectionService.name);

  constructor(private readonly repo: ElectionRepository) {}

  // ============ 批次 ============

  /**
   * M6-20 P0-1：把 Agent 传来的「uuid 或业务编号 EL-YYYY-NNNN」统一解析成批次 id。
   * 编号大小写不敏感；找不到时报 ELECT_NOT_FOUND（不新增错误码）。
   */
  async resolveId(idOrCode: string): Promise<string> {
    const raw = (idOrCode ?? '').trim();
    if (!raw) throw new BizException(ERRORS.ELECT_NOT_FOUND, 'empty electionId');
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
      const found = await this.repo.findById(raw);
      if (!found) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${raw}`);
      return found.id;
    }
    const id = await this.repo.findIdByCode(raw.toUpperCase());
    if (!id) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionCode=${raw}`);
    return id;
  }

  async list(query: ElectionListQueryDto): Promise<ElectionListPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const { total, rows } = await this.repo.findPage({
      page,
      pageSize,
      year: query.year,
      status: query.status as ElectionStatus | undefined,
      keyword: query.keyword?.trim() || undefined,
    });
    return { total, page, pageSize, rows };
  }

  async detail(id: string): Promise<ElectionDetail> {
    const found = await this.repo.findDetail(id);
    if (!found) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${id}`);
    const item = await this.toListItem(found);
    return { ...item, remark: found.remark, rules: this.toRules(found.rules) };
  }

  async create(dto: ElectionCreateDto, auth: RequestAuth): Promise<ElectionDetail> {
    const baseDate = this.parseDate(dto.baseDate);
    const rules = dto.rules ? normalizeRules(dto.rules) : defaultRules();
    const positionIds = this.uniqueIds(dto.positionIds ?? []);
    if (positionIds.length > 13 || positionIds.join(',').length > 500) {
      throw new BizException(ERRORS.ELECT_RULE_INVALID, '岗位范围最多 13 个');
    }
    const code = await this.repo.nextCode(dto.year);
    const created = await this.repo.create({
      code,
      nameZh: dto.nameZh.trim(),
      nameVi: dto.nameVi.trim(),
      nameEn: dto.nameEn?.trim() || null,
      year: dto.year,
      baseDate,
      scopeDeptId: dto.scopeDeptId ?? null,
      positionScope: positionIds.length > 0 ? positionIds.join(',') : null,
      remark: dto.remark?.trim() || null,
      rules,
      createdBy: auth.userId,
    });
    return this.detail(created.id);
  }

  async update(id: string, dto: ElectionUpdateDto, auth: RequestAuth): Promise<ElectionDetail> {
    const existing = await this.requireMutable(id);
    const baseDate = dto.baseDate ? this.parseDate(dto.baseDate) : existing.baseDate;
    const positionIds = dto.positionIds ? this.uniqueIds(dto.positionIds) : this.splitPositions(existing.positionScope);
    await this.repo.updateBasic(id, {
      nameZh: (dto.nameZh ?? existing.nameZh).trim(),
      nameVi: (dto.nameVi ?? existing.nameVi).trim(),
      nameEn: dto.nameEn !== undefined ? dto.nameEn?.trim() || null : existing.nameEn,
      year: dto.year ?? existing.year,
      baseDate,
      scopeDeptId: dto.scopeDeptId !== undefined ? (dto.scopeDeptId ?? null) : existing.scopeDeptId,
      positionScope: positionIds.length > 0 ? positionIds.join(',') : null,
      remark: dto.remark !== undefined ? dto.remark?.trim() || null : existing.remark,
      updatedBy: auth.userId,
    });
    return this.detail(id);
  }

  async remove(id: string, auth: RequestAuth): Promise<{ id: string }> {
    const existing = await this.repo.findById(id);
    if (!existing) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${id}`);
    if (existing.status === 'PUBLISHED' || existing.status === 'CLOSED') {
      throw new BizException(ERRORS.ELECT_STATUS_INVALID, `status=${existing.status}`);
    }
    await this.repo.softDelete(id, auth.userId);
    return { id };
  }

  /** 保存 4 条门槛规则（整体覆盖；已公示/已关闭的批次不允许改口径） */
  async saveRules(id: string, dto: ElectionRulesDto): Promise<ElectionDetail> {
    await this.requireMutable(id);
    const rules = normalizeRules(dto.rules);
    await this.repo.replaceRules(id, rules);
    return this.detail(id);
  }

  // ============ 筛查与候选池 ============

  /**
   * 执行资格筛查：把四类门槛应用到「部门子树 ∩ 岗位范围 ∩ 数据范围 ∩ 在职」的员工集合，
   * 结果整批覆盖写 `sel_election_candidate`（快照，供 M4-05 消费）。
   */
  async screen(id: string, auth: RequestAuth): Promise<ElectionScreeningSummary> {
    const election = await this.repo.findById(id);
    if (!election) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${id}`);
    if (election.status === 'CLOSED' || election.status === 'PUBLISHED') {
      throw new BizException(ERRORS.ELECT_STATUS_INVALID, `status=${election.status}`);
    }

    const rules = this.toRules(await this.repo.findRules(id));
    const seniorityRule = pickRule(rules, 'SENIORITY')?.params ?? null;
    const appraisalRule = pickRule(rules, 'APPRAISAL')?.params ?? null;
    const examRule = pickRule(rules, 'EXAM')?.params ?? null;
    const skillRule = pickRule(rules, 'SKILL')?.params ?? null;

    const positionIds = this.splitPositions(election.positionScope);
    const employees = await this.repo.findScreeningEmployees({
      scopeDeptId: election.scopeDeptId,
      positionIds,
      visibleDeptIds: auth.scope.all ? null : auth.scope.deptIds,
      selfEmployeeId: auth.scope.all ? null : auth.scope.selfEmployeeId,
    });
    const employeeIds = employees.map((e) => e.id);
    const baseDate = election.baseDate;

    const examFrom = new Date(baseDate);
    examFrom.setDate(examFrom.getDate() - (examRule?.windowDays ?? 365));

    const [appraisalRows, attemptRows, skillRows, positionSkillRows] = await Promise.all([
      this.repo.findApprovedAppraisals(employeeIds, baseDate),
      this.repo.findPublishedAttempts(employeeIds, examFrom, baseDate),
      this.repo.findEmployeeSkills(employeeIds),
      this.repo.findPositionSkills(
        Array.from(new Set(employees.map((e) => e.positionId).filter((v): v is string => !!v))),
      ),
    ]);

    // 考核：按员工分组，同步去重（同员工同考核期间只取最新一条，已按 periodEnd 倒序）
    const appraisalByEmployee = new Map<string, AppraisalSample[]>();
    const seenAppraisalPeriod = new Set<string>();
    for (const row of appraisalRows) {
      const periodKey = `${row.employeeId}:${row.periodStart.toISOString().slice(0, 10)}`;
      if (seenAppraisalPeriod.has(periodKey)) continue;
      seenAppraisalPeriod.add(periodKey);
      const list = appraisalByEmployee.get(row.employeeId) ?? [];
      if (list.length >= 6) continue;
      const total = Number(row.totalScore);
      const max = Number(row.maxScore);
      list.push({
        gradeLevel: row.gradeLevel,
        scoreRate: max > 0 ? round2((total / max) * 100) : 0,
      });
      appraisalByEmployee.set(row.employeeId, list);
    }

    // 考试：同人同任务取最新一次（publishedAt 倒序，第一条为准）
    const examByEmployee = new Map<string, Array<{ scoreRate: number; passed: boolean }>>();
    const seenTask = new Set<string>();
    for (const row of attemptRows) {
      const key = `${row.employeeId}:${row.taskId}`;
      if (seenTask.has(key)) continue;
      seenTask.add(key);
      const score = row.score === null ? 0 : Number(row.score);
      const total = Number(row.paper?.totalScore ?? 0);
      const list = examByEmployee.get(row.employeeId) ?? [];
      list.push({
        scoreRate: total > 0 ? round2((score / total) * 100) : 0,
        passed: row.passed ?? false,
      });
      examByEmployee.set(row.employeeId, list);
    }

    // 技能：员工等级 + 岗位要求
    const skillLevels = new Map<string, Map<string, number>>();
    for (const row of skillRows) {
      const map = skillLevels.get(row.employeeId) ?? new Map<string, number>();
      map.set(row.skillId, row.level);
      skillLevels.set(row.employeeId, map);
    }
    const requirementsByPosition = new Map<string, Array<{ skillId: string; requiredLevel: number }>>();
    for (const row of positionSkillRows) {
      const list = requirementsByPosition.get(row.positionId) ?? [];
      list.push({ skillId: row.skillId, requiredLevel: row.requiredLevel });
      requirementsByPosition.set(row.positionId, list);
    }

    const rows = employees.map((emp) => {
      const seniority = evaluateSeniority(emp.hireDate, baseDate, seniorityRule);
      const appraisal = evaluateAppraisal(appraisalByEmployee.get(emp.id) ?? [], appraisalRule);
      const examList = examByEmployee.get(emp.id) ?? [];
      const examStat = {
        sampleCount: examList.length,
        scoreRate:
          examList.length > 0
            ? round2(examList.reduce((s, e) => s + e.scoreRate, 0) / examList.length)
            : null,
        passRate:
          examList.length > 0
            ? round2((examList.filter((e) => e.passed).length / examList.length) * 100)
            : null,
      };
      const exam = evaluateExam(examStat, examRule);
      const skill = evaluateSkill(
        skillLevels.get(emp.id) ?? new Map<string, number>(),
        emp.positionId ? (requirementsByPosition.get(emp.positionId) ?? []) : [],
        skillRule,
      );
      const combined = combineReasons([seniority, appraisal, exam, skill]);
      const metrics: ElectionCandidateRow & { employeeId: string; eligible: boolean } = {
        employeeId: emp.id,
        employeeNo: emp.employeeNo,
        nameZh: emp.nameZh,
        nameVi: emp.nameVi,
        nameEn: emp.nameEn,
        displayName: emp.displayName,
        deptNameZh: emp.deptNameZh,
        deptNameVi: emp.deptNameVi,
        deptNameEn: emp.deptNameEn,
        teamNameZh: emp.teamNameZh,
        teamNameVi: emp.teamNameVi,
        teamNameEn: emp.teamNameEn,
        positionNameZh: emp.positionNameZh,
        positionNameVi: emp.positionNameVi,
        positionNameEn: emp.positionNameEn,
        eligible: combined.eligible,
        failReasons: combined.failReasons,
        seniorityMonths: seniority.months,
        appraisalGrades: appraisal.grades,
        appraisalScoreRate: appraisal.scoreRate,
        examSampleCount: exam.sampleCount,
        examScoreRate: exam.scoreRate,
        examPassRate: exam.passRate,
        skillLevel: skill.skillLevel,
        requiredSkillLevel: skill.requiredSkillLevel,
      };
      return {
        employeeId: emp.id,
        eligible: combined.eligible,
        failReasons: combined.failReasons,
        metrics,
      };
    });

    const written = await this.repo.replaceCandidates(id, rows, auth.userId);
    this.logger.log(`election ${id} screening: ${written} rows, eligible=${rows.filter((r) => r.eligible).length}`);
    return this.summary(id, auth);
  }

  /** 候选池分页（数据范围裁剪：非全厂只能看可见部门内候选人） */
  async candidates(id: string, query: CandidateQueryDto, auth: RequestAuth): Promise<ElectionCandidatePage> {
    await this.requireScreened(id);
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 20, ELECTION_CANDIDATE_MAX_PAGE_SIZE);
    const eligible =
      query.eligible === 'true' ? true : query.eligible === 'false' ? false : undefined;
    const { total, rows } = await this.repo.findCandidates({
      electionId: id,
      page,
      pageSize,
      keyword: query.keyword?.trim() || undefined,
      eligible,
      reason: query.reason as ElectionFailReason | undefined,
      ...this.scopeOf(auth),
    });
    return { total, page, pageSize, rows };
  }

  /** 筛查统计：通过/淘汰人数 + 淘汰原因分布 */
  async summary(id: string, auth: RequestAuth): Promise<ElectionScreeningSummary> {
    const election = await this.repo.findById(id);
    if (!election) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${id}`);
    const scope = this.scopeOf(auth);
    const all = await this.repo.findAllCandidates(id, scope);
    const eligibleCount = all.filter((r) => r.eligible).length;
    const ineligibleCount = all.length - eligibleCount;
    const reasonRows = await this.repo.findCandidateFailReasons(id, scope);
    const counter = new Map<ElectionFailReason, number>();
    for (const reasons of reasonRows) {
      for (const reason of reasons) counter.set(reason, (counter.get(reason) ?? 0) + 1);
    }
    const reasons = Array.from(counter.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);
    return {
      electionId: id,
      count: all.length,
      eligibleCount,
      ineligibleCount,
      eligibleRate: all.length > 0 ? round2((eligibleCount / all.length) * 100) : 0,
      screenedAt: election.screenedAt ? election.screenedAt.toISOString() : null,
      reasons,
    };
  }

  /** 候选池 CSV（UTF-8 BOM）；行数超 20000 报 5007 */
  async exportCsv(
    id: string,
    query: CandidateExportQueryDto,
    auth: RequestAuth,
  ): Promise<{ buffer: Buffer; filename: string; rowCount: number }> {
    const election = await this.requireScreened(id);
    const rows = await this.repo.findAllCandidates(id, this.scopeOf(auth));
    if (rows.length > ELECTION_MAX_EXPORT_ROWS) {
      throw new BizException(ERRORS.ELECT_EXPORT_TOO_MANY_ROWS, `rows=${rows.length}`);
    }
    const lang = (query.lang ?? 'zh-CN') as 'zh-CN' | 'vi-VN' | 'en-US';
    const header = CSV_HEADERS[lang] ?? CSV_HEADERS['zh-CN'];
    const [passText, failText] = RESULT_TEXT[lang] ?? RESULT_TEXT['zh-CN'];
    const lines = [header.map(csvCell).join(',')];
    for (const row of rows) {
      lines.push(
        [
          row.employeeNo,
          pickName(row, lang),
          pickOrg(row.deptNameZh, row.deptNameVi, row.deptNameEn, lang) ?? '',
          pickOrg(row.teamNameZh, row.teamNameVi, row.teamNameEn, lang) ?? '',
          pickOrg(row.positionNameZh, row.positionNameVi, row.positionNameEn, lang) ?? '',
          row.eligible ? passText : failText,
          row.failReasons.join('|'),
          row.seniorityMonths ?? '',
          row.appraisalGrades.join('|'),
          row.appraisalScoreRate ?? '',
          row.examSampleCount,
          row.examScoreRate ?? '',
          row.examPassRate ?? '',
          row.skillLevel ?? '',
          row.requiredSkillLevel ?? '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
    const body = `\ufeff${lines.join('\r\n')}`;
    return {
      buffer: Buffer.from(body, 'utf8'),
      filename: `election-candidates-${election.code}-${this.stamp()}.csv`,
      rowCount: rows.length,
    };
  }

  // ============ 内部工具 ============

  private scopeOf(auth: RequestAuth): CandidateScope {
    if (auth.scope.all) return { visibleDeptIds: null, selfEmployeeId: null };
    return {
      visibleDeptIds: auth.scope.deptIds,
      selfEmployeeId: auth.scope.deptIds.length === 0 ? auth.scope.selfEmployeeId : null,
    };
  }

  private async toListItem(row: {
    id: string;
    code: string;
    nameZh: string;
    nameVi: string;
    nameEn: string | null;
    year: number;
    baseDate: Date;
    status: string;
    scopeDeptId: string | null;
    positionScope: string | null;
    screenedAt: Date | null;
    updatedAt: Date;
  }): Promise<ElectionListItem> {
    const page = await this.repo.findPage({ page: 1, pageSize: 1, keyword: row.code });
    const item = page.rows.find((r) => r.id === row.id) as ElectionListItem | undefined;
    return (
      item ?? {
        id: row.id,
        code: row.code,
        nameZh: row.nameZh,
        nameVi: row.nameVi,
        nameEn: row.nameEn,
        year: row.year,
        baseDate: this.dateKey(row.baseDate),
        status: row.status as ElectionStatus,
        scopeDeptId: row.scopeDeptId,
        scopeDeptNameZh: null,
        positionIds: this.splitPositions(row.positionScope),
        positionNamesZh: [],
        candidateCount: 0,
        eligibleCount: 0,
        screenedAt: row.screenedAt ? row.screenedAt.toISOString() : null,
        updatedAt: row.updatedAt.toISOString(),
      }
    );
  }

  private toRules(
    rows: Array<{ type: string; enabled: boolean; params: unknown }>,
  ): ElectionRule[] {
    if (rows.length === 0) return defaultRules();
    return sortRules(
      rows.map((r) => ({
        type: r.type as ElectionRule['type'],
        enabled: r.enabled,
        params: r.params as never,
      })) as ElectionRule[],
    );
  }

  private async requireMutable(id: string) {
    const existing = await this.repo.findById(id);
    if (!existing) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${id}`);
    if (existing.status === 'CLOSED' || existing.status === 'PUBLISHED') {
      throw new BizException(ERRORS.ELECT_STATUS_INVALID, `status=${existing.status}`);
    }
    return existing;
  }

  private async requireScreened(id: string) {
    const existing = await this.repo.findById(id);
    if (!existing) throw new BizException(ERRORS.ELECT_NOT_FOUND, `electionId=${id}`);
    if (!existing.screenedAt) throw new BizException(ERRORS.ELECT_NOT_SCREENED, `electionId=${id}`);
    return existing;
  }

  private parseDate(value: string): Date {
    if (!DATE.test(value)) throw new BizException(ERRORS.ELECT_BASE_DATE_INVALID, `baseDate=${value}`);
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) {
      throw new BizException(ERRORS.ELECT_BASE_DATE_INVALID, `baseDate=${value}`);
    }
    return date;
  }

  private uniqueIds(values: string[]): string[] {
    return Array.from(new Set(values.filter((v) => typeof v === 'string' && v.trim().length > 0)));
  }

  private splitPositions(value: string | null): string[] {
    if (!value) return [];
    return value
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
  }

  private dateKey(date: Date): string {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private stamp(): string {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}`;
  }
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function pickName(row: ElectionCandidateRow, lang: 'zh-CN' | 'vi-VN' | 'en-US'): string {
  if (lang === 'vi-VN') return row.nameVi;
  if (lang === 'en-US') return row.nameEn || row.displayName;
  return row.nameZh || row.displayName;
}

/** 部门 / 班组 / 岗位名称按导出语言取；缺该语言时退回中文 */
function pickOrg(
  zh: string | null,
  vi: string | null,
  en: string | null,
  lang: 'zh-CN' | 'vi-VN' | 'en-US',
): string | null {
  if (lang === 'vi-VN') return vi || zh;
  if (lang === 'en-US') return en || zh;
  return zh;
}