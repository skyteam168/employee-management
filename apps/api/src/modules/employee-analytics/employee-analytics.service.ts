import { Injectable } from '@nestjs/common';
import type { Dept } from '@prisma/client';
import {
  EMPLOYEE_ANALYTICS_DEFAULT_DAYS,
  EMPLOYEE_ANALYTICS_MAX_EXPORT_ROWS,
  EMPLOYEE_ANALYTICS_MAX_RANGE_DAYS,
  EMPLOYEE_ANALYTICS_MIN_SAMPLE,
  EMPLOYEE_ANALYTICS_MIN_SAMPLE_MAX,
  EMPLOYEE_ANALYTICS_MIN_SAMPLE_MIN,
  EMPLOYEE_ANALYTICS_PERSONAL_TOP_N,
  ERRORS,
  type EmployeeAnalyticsDimension,
  type EmployeeGrowthCurve,
  type EmployeeGrowthPoint,
  type EmployeeRankingPersonRow,
  type EmployeeRankingRow,
  type EmployeeRankingSummary,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { DeptService } from '../dept/dept.service';
import { examTaskScopeWhere } from '../exam-shared/exam-scope.util';
import type {
  EmployeeGrowthQueryDto,
  EmployeeRankingExportQueryDto,
  EmployeeRankingQueryDto,
} from './dto/employee-analytics.dto';
import { EmployeeAnalyticsRepository, type RankingAttemptRow } from './employee-analytics.repository';

/** 胡志明市固定 UTC+7（无夏令时），区间边界与日期展示都按此时区 */
const HCM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = EMPLOYEE_ANALYTICS_DEFAULT_DAYS;
const MAX_RANGE_DAYS = EMPLOYEE_ANALYTICS_MAX_RANGE_DAYS;
const DEFAULT_MIN_SAMPLE = EMPLOYEE_ANALYTICS_MIN_SAMPLE;
const MIN_SAMPLE_MIN = EMPLOYEE_ANALYTICS_MIN_SAMPLE_MIN;
const MIN_SAMPLE_MAX = EMPLOYEE_ANALYTICS_MIN_SAMPLE_MAX;
const PERSONAL_TOP_N = EMPLOYEE_ANALYTICS_PERSONAL_TOP_N;
const MAX_EXPORT_ROWS = EMPLOYEE_ANALYTICS_MAX_EXPORT_ROWS;
/** 浮点比较容差（得分率已保留 2 位小数） */
const EPS = 1e-9;

type Lang = 'zh-CN' | 'vi-VN' | 'en-US';

/** 排名维度对应的组织类型（与 Dept.type 对应） */
const ORG_TYPE: Record<EmployeeAnalyticsDimension, string> = {
  workshop: 'WORKSHOP',
  team: 'TEAM',
};

const CSV_HEADERS: Record<Lang, string[]> = {
  'zh-CN': ['层级', '编号', '名称', '名次', '样本量', '人数', '得分率(%)', '平均分', '通过率(%)', '参与率(%)', '考核均分'],
  'vi-VN': ['Cấp', 'Mã', 'Tên', 'Hạng', 'Số mẫu', 'Số người', 'Tỷ lệ điểm (%)', 'Điểm TB', 'Tỷ lệ đạt (%)', 'Tỷ lệ tham gia (%)', 'Điểm đánh giá TB'],
  'en-US': ['Level', 'Code', 'Name', 'Rank', 'Sample', 'People', 'Score rate (%)', 'Avg score', 'Pass rate (%)', 'Participation (%)', 'Appraisal avg'],
};

const LEVEL_TEXT: Record<Lang, { workshop: string; team: string; person: string }> = {
  'zh-CN': { workshop: '车间', team: '班组', person: '个人' },
  'vi-VN': { workshop: 'Xưởng', team: 'Tổ', person: 'Cá nhân' },
  'en-US': { workshop: 'Workshop', team: 'Team', person: 'Person' },
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 瞬间 → 胡志明墙上时间（用 UTC getter 读） */
function hcmWall(date: Date): Date {
  return new Date(date.getTime() + HCM_OFFSET_MS);
}

function hcmDateKey(date: Date): string {
  const wall = hcmWall(date);
  return `${wall.getUTCFullYear()}-${pad2(wall.getUTCMonth() + 1)}-${pad2(wall.getUTCDate())}`;
}

function hcmDateTime(date: Date): string {
  const wall = hcmWall(date);
  return `${hcmDateKey(date)} ${pad2(wall.getUTCHours())}${pad2(wall.getUTCMinutes())}`;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Σ分子 ÷ Σ分母 × 100；分母为 0 时返回 0（与 M4-01/02 一致） */
function rateOf(numerator: number, denominator: number): number {
  return denominator > 0 ? round2((numerator / denominator) * 100) : 0;
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 一条已发布成绩的得分率（满分取试卷 totalScore） */
function scoreRateOf(row: RankingAttemptRow): number {
  const total = Number(row.paper.totalScore);
  const score = row.score === null ? 0 : Number(row.score);
  return rateOf(score, total);
}

/** 同人同任务取最新一次：入参已按 publishedAt / attemptNo 倒序，保留首条 */
function dedupeLatest(rows: RankingAttemptRow[]): RankingAttemptRow[] {
  const map = new Map<string, RankingAttemptRow>();
  for (const row of rows) {
    const key = `${row.employeeId}|${row.taskId}`;
    if (!map.has(key)) map.set(key, row);
  }
  return [...map.values()];
}

/** 组织聚合桶 */
interface OrgBucket {
  scoreSum: number;
  fullSum: number;
  sampleCount: number;
  passedCount: number;
  employeeIds: Set<string>;
}

interface PersonalBucket {
  row: RankingAttemptRow;
  scoreSum: number;
  fullSum: number;
  sampleCount: number;
  passedCount: number;
  latestPublishedAt: Date | null;
}

interface OrgScope {
  dimension: EmployeeAnalyticsDimension;
  orgs: Dept[];
  deptMap: Map<string, Dept>;
}

/**
 * 人员分析（M4-03）：车间/班组排名 + 个人成长曲线 + 排名明细 CSV 导出。
 * 口径见 `docs/M4-03车间班组排名与个人成长曲线设计方案.md`：
 * - 样本与 M4-01/02 同源（已发布且已判分，同人同任务取最新一次，区间按 publishedAt）；
 * - 排名主键 = 得分率，次级序 通过率 → 参与率 → 编号；
 * - 组织排名受 minSample 门槛（不足只标注不排名），个人榜不设门槛；
 * - 员工归属取当前主档 workshopId / teamId（页面注明「按当前组织归属统计」）。
 */
@Injectable()
export class EmployeeAnalyticsService {
  constructor(
    private readonly repo: EmployeeAnalyticsRepository,
    private readonly deptService: DeptService,
  ) {}

  /** 车间/班组排名 + 个人榜（`GET /analytics/employee/ranking`） */
  async ranking(query: EmployeeRankingQueryDto, auth: RequestAuth): Promise<EmployeeRankingSummary> {
    const dimension = this.resolveDimension(query.dimension);
    const minSample = this.resolveMinSample(query.minSample);
    const { from, to, fromKey, toKey, deptIds, employeeId, deptOutOfScope } = await this.buildFilter(
      query,
      auth,
    );
    const range = { from: fromKey, to: toKey };

    const orgScope = deptOutOfScope ? null : await this.resolveOrgScope(dimension, query, auth);
    if (!orgScope) {
      // deptId / parentId 超出可见组织：按无数据处理，不回显名称（方案 §3.2）
      return {
        range,
        dimension,
        minSample,
        kpi: { orgCount: 0, rankedOrgCount: 0, employeeCount: 0, sampleCount: 0, avgScoreRate: 0, topOrgId: null },
        rows: [],
        employees: [],
      };
    }

    const scopeWhere = examTaskScopeWhere(auth.scope);
    const [attemptRows, participantRows, appraisalRows] = await Promise.all([
      this.repo.findPublishedAttempts({ from, to, scopeWhere, deptIds, employeeId }),
      this.repo.findParticipants({ from, to, scopeWhere, deptIds, employeeId }),
      this.repo.findAppraisals({ from, to, deptIds, employeeId }),
    ]);
    const attempts = dedupeLatest(attemptRows);
    const orgIdSet = new Set(orgScope.orgs.map((org) => org.id));
    const keyOf = this.orgKeyResolver(dimension);

    // ===== 组织维度聚合 =====
    const buckets = new Map<string, OrgBucket>();
    const total = { scoreSum: 0, fullSum: 0, sampleCount: 0, employeeIds: new Set<string>() };
    for (const row of attempts) {
      if (row.employee.employmentStatus === 'RESIGNED') continue;
      const key = keyOf(row.employee);
      if (!key || !orgIdSet.has(key)) continue;
      const full = Number(row.paper.totalScore);
      const score = row.score === null ? 0 : Number(row.score);
      const bucket = buckets.get(key) ?? {
        scoreSum: 0,
        fullSum: 0,
        sampleCount: 0,
        passedCount: 0,
        employeeIds: new Set<string>(),
      };
      bucket.scoreSum += score;
      bucket.fullSum += full;
      bucket.sampleCount += 1;
      if (row.passed === true) bucket.passedCount += 1;
      bucket.employeeIds.add(row.employeeId);
      buckets.set(key, bucket);

      total.scoreSum += score;
      total.fullSum += full;
      total.sampleCount += 1;
      total.employeeIds.add(row.employeeId);
    }

    // ===== 参与率分母：区间内任务应考人（去重） =====
    const duty = new Map<string, Set<string>>();
    for (const row of participantRows) {
      const key = keyOf(row.employee);
      if (!key || !orgIdSet.has(key)) continue;
      const set = duty.get(key) ?? new Set<string>();
      set.add(row.employeeId);
      duty.set(key, set);
    }

    // ===== 考核均分（辅助列，不参与排序） =====
    const appraisal = new Map<string, { sum: number; count: number }>();
    for (const row of appraisalRows) {
      const key = keyOf(row.employee);
      if (!key || !orgIdSet.has(key)) continue;
      const max = Number(row.maxScore);
      if (max <= 0) continue;
      const bucket = appraisal.get(key) ?? { sum: 0, count: 0 };
      bucket.sum += (Number(row.totalScore) / max) * 100;
      bucket.count += 1;
      appraisal.set(key, bucket);
    }

    const rows: EmployeeRankingRow[] = orgScope.orgs.map((org) => {
      const bucket = buckets.get(org.id);
      const sampleCount = bucket?.sampleCount ?? 0;
      const dutyCount = duty.get(org.id)?.size ?? 0;
      const employeeCount = bucket?.employeeIds.size ?? 0;
      const ap = appraisal.get(org.id);
      const parent = org.parentId ? orgScope.deptMap.get(org.parentId) : undefined;
      return {
        id: org.id,
        code: org.code,
        nameZh: org.nameZh,
        nameVi: org.nameVi,
        nameEn: org.nameEn,
        level: dimension === 'workshop' ? 'WORKSHOP' : 'TEAM',
        // 口径：班组行带所属车间；车间行不再上溯到工厂层级（与 EmployeeRankingRow 契约一致）
        parentId: dimension === 'workshop' ? null : org.parentId,
        parentNameZh: dimension === 'workshop' ? null : (parent?.nameZh ?? null),
        rank: null,
        notEnoughSample: sampleCount < minSample,
        sampleCount,
        employeeCount,
        scoreRate: rateOf(bucket?.scoreSum ?? 0, bucket?.fullSum ?? 0),
        avgScore: sampleCount > 0 ? round2((bucket?.scoreSum ?? 0) / sampleCount) : 0,
        passRate: sampleCount > 0 ? round2(((bucket?.passedCount ?? 0) / sampleCount) * 100) : 0,
        participationRate: dutyCount > 0 ? round2((employeeCount / dutyCount) * 100) : 0,
        appraisalAvgScore: ap && ap.count > 0 ? round2(ap.sum / ap.count) : null,
      };
    });

    this.sortOrgRows(rows);
    let rank = 0;
    for (const row of rows) {
      if (row.notEnoughSample) {
        row.rank = null;
      } else {
        rank += 1;
        row.rank = rank;
      }
    }
    // 样本不足排在有名次之后，保持各自内部排序
    rows.sort((a, b) => Number(a.notEnoughSample) - Number(b.notEnoughSample));

    const ranked = rows.filter((row) => row.rank !== null);
    const topOrgId = ranked.length > 0 ? ranked.find((row) => row.rank === 1)?.id ?? null : null;

    // ===== 个人榜（不设门槛，最多 50 人） =====
    const personal = new Map<string, PersonalBucket>();
    for (const row of attempts) {
      if (row.employee.employmentStatus === 'RESIGNED') continue;
      const key = keyOf(row.employee);
      if (!key || !orgIdSet.has(key)) continue;
      const bucket = personal.get(row.employeeId) ?? {
        row,
        scoreSum: 0,
        fullSum: 0,
        sampleCount: 0,
        passedCount: 0,
        latestPublishedAt: null,
      };
      bucket.scoreSum += row.score === null ? 0 : Number(row.score);
      bucket.fullSum += Number(row.paper.totalScore);
      bucket.sampleCount += 1;
      if (row.passed === true) bucket.passedCount += 1;
      const publishedAt = row.publishedAt ?? new Date(0);
      if (!bucket.latestPublishedAt || publishedAt.getTime() > bucket.latestPublishedAt.getTime()) {
        bucket.latestPublishedAt = publishedAt;
      }
      personal.set(row.employeeId, bucket);
    }

    const persons: EmployeeRankingPersonRow[] = [...personal.values()]
      .map((bucket) => {
        const team = bucket.row.employee.teamId ? orgScope.deptMap.get(bucket.row.employee.teamId) : undefined;
        const workshop = bucket.row.employee.workshopId
          ? orgScope.deptMap.get(bucket.row.employee.workshopId)
          : undefined;
        return {
          employeeId: bucket.row.employeeId,
          employeeNo: bucket.row.employee.employeeNo,
          displayName: bucket.row.employee.displayName,
          teamNameZh: team?.nameZh ?? null,
          workshopNameZh: workshop?.nameZh ?? null,
          rank: 0,
          sampleCount: bucket.sampleCount,
          scoreRate: rateOf(bucket.scoreSum, bucket.fullSum),
          avgScore: bucket.sampleCount > 0 ? round2(bucket.scoreSum / bucket.sampleCount) : 0,
          passRate: bucket.sampleCount > 0 ? round2((bucket.passedCount / bucket.sampleCount) * 100) : 0,
          latestPublishedAt: bucket.latestPublishedAt ? bucket.latestPublishedAt.toISOString() : null,
        };
      })
      .sort(
        (a, b) =>
          b.scoreRate - a.scoreRate ||
          b.passRate - a.passRate ||
          a.employeeNo.localeCompare(b.employeeNo),
      )
      .map((row, index) => ({ ...row, rank: index + 1 }));

    return {
      range,
      dimension,
      minSample,
      kpi: {
        orgCount: rows.length,
        rankedOrgCount: ranked.length,
        employeeCount: total.employeeIds.size,
        sampleCount: total.sampleCount,
        avgScoreRate: rateOf(total.scoreSum, total.fullSum),
        topOrgId,
      },
      rows,
      employees: persons.slice(0, PERSONAL_TOP_N),
    };
  }

  /** 个人成长曲线（`GET /analytics/employee/growth`） */
  async growth(query: EmployeeGrowthQueryDto, auth: RequestAuth): Promise<EmployeeGrowthCurve> {
    const { from, to, fromKey, toKey, deptIds, employeeId, deptOutOfScope } = await this.buildFilter(
      query,
      auth,
    );
    const target = deptOutOfScope ? null : await this.repo.findEmployee(query.employeeId, deptIds);
    if (!target) {
      // 不存在与不在数据范围内统一 4054，避免越权探测
      throw new BizException(ERRORS.EMPLOYEE_ANALYTICS_EMPLOYEE_NOT_FOUND, `employeeId=${query.employeeId}`);
    }
    if (employeeId && employeeId !== target.id) {
      throw new BizException(ERRORS.EMPLOYEE_ANALYTICS_EMPLOYEE_NOT_FOUND, `employeeId=${query.employeeId}`);
    }

    const depts = await this.deptService.flat(auth);
    const deptMap = new Map(depts.map((dept) => [dept.id, dept]));
    const scopeWhere = examTaskScopeWhere(auth.scope);
    const attempts = dedupeLatest(
      await this.repo.findPublishedAttempts({ from, to, scopeWhere, deptIds, employeeId }),
    );

    const byTask = new Map<string, RankingAttemptRow[]>();
    for (const row of attempts) {
      const list = byTask.get(row.taskId) ?? [];
      list.push(row);
      byTask.set(row.taskId, list);
    }

    const mine = attempts
      .filter((row) => row.employeeId === target.id)
      .sort(
        (a, b) => a.task.endAt.getTime() - b.task.endAt.getTime() || a.task.code.localeCompare(b.task.code),
      );

    const points: EmployeeGrowthPoint[] = [];
    const teamBaseline: Array<{ taskId: string; scoreRate: number }> = [];
    const factoryBaseline: Array<{ taskId: string; scoreRate: number }> = [];

    for (const row of mine) {
      const rate = scoreRateOf(row);
      const peers = byTask.get(row.taskId) ?? [];
      const teamPeers = target.teamId ? peers.filter((peer) => peer.employee.teamId === target.teamId) : [];
      const better = teamPeers.filter((peer) => scoreRateOf(peer) > rate + EPS).length;
      points.push({
        taskId: row.taskId,
        taskCode: row.task.code,
        titleZh: row.task.titleZh,
        titleVi: row.task.titleVi,
        titleEn: row.task.titleEn,
        endedAt: row.task.endAt.toISOString(),
        publishedAt: (row.publishedAt ?? row.task.endAt).toISOString(),
        scoreRate: rate,
        score: row.score === null ? 0 : round2(Number(row.score)),
        maxScore: round2(Number(row.paper.totalScore)),
        passed: row.passed,
        rankInTeam: teamPeers.length >= 2 ? better + 1 : null,
        teamSampleCount: teamPeers.length,
      });
      if (teamPeers.length > 0) {
        const teamRate = teamPeers.reduce((sum, peer) => sum + scoreRateOf(peer), 0) / teamPeers.length;
        teamBaseline.push({ taskId: row.taskId, scoreRate: round2(teamRate) });
      }
      if (peers.length > 0) {
        const factoryRate = peers.reduce((sum, peer) => sum + scoreRateOf(peer), 0) / peers.length;
        factoryBaseline.push({ taskId: row.taskId, scoreRate: round2(factoryRate) });
      }
    }

    const myAvg =
      points.length > 0 ? points.reduce((sum, point) => sum + point.scoreRate, 0) / points.length : 0;
    const teamAvg =
      teamBaseline.length > 0
        ? teamBaseline.reduce((sum, point) => sum + point.scoreRate, 0) / teamBaseline.length
        : null;

    // 连续升 / 降：从末点往前数，持平打断
    let upStreak = 0;
    let downStreak = 0;
    for (let index = points.length - 1; index > 0; index -= 1) {
      const diff = points[index].scoreRate - points[index - 1].scoreRate;
      if (diff > EPS && downStreak === 0) upStreak += 1;
      else if (diff < -EPS && upStreak === 0) downStreak += 1;
      else break;
    }

    const team = target.teamId ? deptMap.get(target.teamId) : undefined;
    const workshop = target.workshopId ? deptMap.get(target.workshopId) : undefined;

    return {
      employee: {
        id: target.id,
        employeeNo: target.employeeNo,
        displayName: target.displayName,
        teamNameZh: team?.nameZh ?? null,
        teamNameVi: team?.nameVi ?? null,
        workshopNameZh: workshop?.nameZh ?? null,
        employmentStatus: target.employmentStatus,
      },
      teamBaseline,
      factoryBaseline,
      range: { from: fromKey, to: toKey },
      points,
      trend: {
        delta: points.length >= 2 ? round2(points[points.length - 1].scoreRate - points[0].scoreRate) : 0,
        max: points.length > 0 ? Math.max(...points.map((point) => point.scoreRate)) : 0,
        min: points.length > 0 ? Math.min(...points.map((point) => point.scoreRate)) : 0,
        upStreak,
        downStreak,
        vsTeam: teamAvg === null ? null : round2(myAvg - teamAvg),
      },
      insufficient: points.length < 2,
    };
  }

  /** 排名明细 CSV（UTF-8 BOM）；行数超 20000 报 4051 */
  async exportCsv(
    query: EmployeeRankingExportQueryDto,
    auth: RequestAuth,
  ): Promise<{ buffer: Buffer; filename: string; rowCount: number }> {
    const summary = await this.ranking(query, auth);
    const lineCount = summary.rows.length + summary.employees.length;
    if (lineCount > MAX_EXPORT_ROWS) {
      throw new BizException(ERRORS.EXAM_RESULT_EXPORT_TOO_LARGE, `rows=${lineCount}`);
    }

    const lang = (query.lang ?? 'zh-CN') as Lang;
    const header = CSV_HEADERS[lang] ?? CSV_HEADERS['zh-CN'];
    const levels = LEVEL_TEXT[lang] ?? LEVEL_TEXT['zh-CN'];
    const lines: string[] = [header.map(csvCell).join(',')];

    for (const row of summary.rows) {
      lines.push(
        [
          levels[row.level === 'WORKSHOP' ? 'workshop' : 'team'],
          row.code,
          this.pickOrgName(row, lang),
          row.rank ?? '',
          row.sampleCount,
          row.employeeCount,
          row.scoreRate,
          row.avgScore,
          row.passRate,
          row.participationRate,
          row.appraisalAvgScore ?? '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
    for (const row of summary.employees) {
      lines.push(
        [
          levels.person,
          row.employeeNo,
          row.displayName,
          row.rank,
          row.sampleCount,
          '',
          row.scoreRate,
          row.avgScore,
          row.passRate,
          '',
          '',
        ]
          .map(csvCell)
          .join(','),
      );
    }

    const stamp = hcmDateTime(new Date()).replace(/[-: ]/g, '');
    return {
      buffer: Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8'),
      filename: `employee-ranking-${stamp}.csv`,
      rowCount: lineCount,
    };
  }

  // ===== 内部工具 =====

  private pickOrgName(row: EmployeeRankingRow, lang: Lang): string {
    if (lang === 'vi-VN') return row.nameVi;
    if (lang === 'en-US') return row.nameEn ?? row.nameZh;
    return row.nameZh;
  }

  private resolveDimension(raw: string | undefined): EmployeeAnalyticsDimension {
    if (raw === undefined || raw === '') return 'workshop';
    if (raw === 'workshop' || raw === 'team') return raw;
    throw new BizException(ERRORS.EMPLOYEE_RANKING_DIMENSION_INVALID, `dimension=${raw}`);
  }

  /** minSample 只作用于组织层级；非整数或越界 → 4055 */
  private resolveMinSample(raw: number | undefined): number {
    if (raw === undefined) return DEFAULT_MIN_SAMPLE;
    if (!Number.isInteger(raw) || raw < MIN_SAMPLE_MIN || raw > MIN_SAMPLE_MAX) {
      throw new BizException(
        ERRORS.EMPLOYEE_ANALYTICS_MIN_SAMPLE_INVALID,
        `minSample=${raw}`,
      );
    }
    return raw;
  }

  private orgKeyResolver(dimension: EmployeeAnalyticsDimension) {
    return (employee: { workshopId: string | null; teamId: string | null }): string | null =>
      dimension === 'workshop' ? employee.workshopId : employee.teamId;
  }

  /** 排序：得分率降序 → 通过率降序 → 参与率降序 → 编号升序（稳定可复现） */
  private sortOrgRows(rows: EmployeeRankingRow[]): void {
    rows.sort(
      (a, b) =>
        b.scoreRate - a.scoreRate ||
        b.passRate - a.passRate ||
        b.participationRate - a.participationRate ||
        a.code.localeCompare(b.code),
    );
  }

  private async buildFilter(
    query: { from?: string; to?: string; deptId?: string },
    auth: RequestAuth,
  ): Promise<{
    from: Date;
    to: Date;
    fromKey: string;
    toKey: string;
    deptIds?: string[];
    employeeId?: string;
    /** deptId 超出可见组织（按无数据处理，不抛 403） */
    deptOutOfScope: boolean;
  }> {
    const todayKey = hcmDateKey(new Date());
    const defaultFromKey = hcmDateKey(new Date(Date.now() - (DEFAULT_DAYS - 1) * DAY_MS));
    const toKey = query.to ?? todayKey;
    const fromKey = query.from ?? defaultFromKey;

    const from = new Date(`${fromKey}T00:00:00.000+07:00`);
    const to = new Date(`${toKey}T23:59:59.999+07:00`);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from.getTime() > to.getTime()) {
      throw new BizException(ERRORS.EXAM_RESULT_RANGE_INVALID, `from=${fromKey} to=${toKey}`);
    }
    const days = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS) {
      throw new BizException(ERRORS.EXAM_RESULT_RANGE_INVALID, `days=${days}`);
    }

    let deptIds: string[] | undefined;
    let deptOutOfScope = false;
    if (query.deptId) {
      const subtree = await this.collectDeptSubtree(query.deptId, auth);
      // 超出可见组织的 deptId 按无数据处理（不抛 403、不回显名称）
      deptOutOfScope = subtree === null;
      deptIds = subtree ? [...subtree] : [];
    } else if (!auth.scope.all) {
      deptIds = auth.scope.deptIds;
    }

    // 仅本人范围：只算本人（方案 §3.1）
    const employeeId =
      !auth.scope.all && (deptIds === undefined || deptIds.length === 0)
        ? auth.scope.selfEmployeeId ?? undefined
        : undefined;

    return { from, to, fromKey, toKey, deptIds, employeeId, deptOutOfScope };
  }

  /** 部门子树（只在本账号可见组织内展开；越权返回 null，由调用方按无数据处理） */
  private async collectDeptSubtree(rootId: string, auth: RequestAuth): Promise<Set<string> | null> {
    const depts = await this.deptService.flat(auth);
    if (!depts.some((dept) => dept.id === rootId)) return null;
    return this.subtreeIds(rootId, depts);
  }

  private subtreeIds(rootId: string, depts: Dept[]): Set<string> {
    const children = new Map<string, string[]>();
    for (const dept of depts) {
      if (!dept.parentId) continue;
      const list = children.get(dept.parentId) ?? [];
      list.push(dept.id);
      children.set(dept.parentId, list);
    }
    const result = new Set<string>();
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      if (result.has(current)) continue;
      result.add(current);
      queue.push(...(children.get(current) ?? []));
    }
    return result;
  }

  /** 目标组织清单：按维度取可见车间 / 班组，支持 deptId 子树与 parentId 钻取 */
  private async resolveOrgScope(
    dimension: EmployeeAnalyticsDimension,
    query: EmployeeRankingQueryDto,
    auth: RequestAuth,
  ): Promise<OrgScope | null> {
    const depts = await this.deptService.flat(auth);
    const deptMap = new Map(depts.map((dept) => [dept.id, dept]));
    const targetType = ORG_TYPE[dimension];

    let orgs = depts.filter((dept) => String(dept.type) === targetType);

    if (query.deptId) {
      if (!deptMap.has(query.deptId)) return null;
      const subtree = this.subtreeIds(query.deptId, depts);
      orgs = orgs.filter((dept) => subtree.has(dept.id));
    }
    if (query.parentId) {
      if (!deptMap.has(query.parentId)) return null;
      // parentId 只对班组维度生效：限定某个车间下的班组
      if (dimension === 'team') orgs = orgs.filter((dept) => dept.parentId === query.parentId);
    }

    orgs = [...orgs].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
    return { dimension, orgs, deptMap };
  }
}