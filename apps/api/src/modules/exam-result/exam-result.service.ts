import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ERRORS } from '@em/shared';
import type {
  ExamResultGranularity,
  ExamResultKpi,
  ExamResultScoreBucket,
  ExamResultScoreBucketKey,
  ExamResultSummary,
  ExamResultTaskRow,
  ExamResultTrendPoint,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth, ResolvedScope } from '../../core/context/auth-context';
import { DeptService } from '../dept/dept.service';
import type { ExamResultExportQueryDto, ExamResultQueryDto } from './dto/exam-result.dto';
import {
  ExamResultRepository,
  type ExamResultFilter,
  type ResultAttemptRow,
  type ResultParticipantRow,
} from './exam-result.repository';

/** 胡志明市固定 UTC+7（无夏令时），统计分桶与日期展示都按此时区 */
const HCM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 90;
const MAX_RANGE_DAYS = 366;
const DAY_GRANULARITY_MAX_DAYS = 60;
const MAX_EXPORT_ROWS = 20000;
const MAX_TASK_ROWS = 20;

const SCORE_BUCKETS: Array<{ key: ExamResultScoreBucketKey; min: number; max: number }> = [
  { key: 'lt60', min: 0, max: 60 },
  { key: 'b60', min: 60, max: 70 },
  { key: 'b70', min: 70, max: 80 },
  { key: 'b80', min: 80, max: 90 },
  { key: 'b90', min: 90, max: 100.0001 },
];

const CSV_HEADERS: Record<string, string[]> = {
  'zh-CN': ['任务编号', '任务名称', '试卷编号', '员工工号', '姓名', '部门', '岗位', '得分', '满分', '得分率(%)', '是否及格', '作答轮次', '提交时间', '发布时间', '切屏次数'],
  'vi-VN': ['Mã kỳ thi', 'Tên kỳ thi', 'Mã đề thi', 'Mã nhân viên', 'Họ tên', 'Bộ phận', 'Chức vụ', 'Điểm', 'Điểm tối đa', 'Tỷ lệ điểm (%)', 'Đạt', 'Lần làm bài', 'Thời gian nộp', 'Thời gian công bố', 'Số lần chuyển màn hình'],
  'en-US': ['Task code', 'Task name', 'Paper code', 'Employee no', 'Name', 'Department', 'Position', 'Score', 'Max score', 'Score rate (%)', 'Passed', 'Attempt no', 'Submitted at', 'Published at', 'Switch count'],
};

const CSV_PASS_TEXT: Record<string, [string, string]> = {
  'zh-CN': ['是', '否'],
  'vi-VN': ['Có', 'Không'],
  'en-US': ['Yes', 'No'],
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 瞬间 → 胡志明墙上时间（用 UTC getter 读） */
function hcmWall(date: Date): Date {
  return new Date(date.getTime() + HCM_OFFSET_MS);
}

function hcmDateKey(date: Date): string {
  const w = hcmWall(date);
  return `${w.getUTCFullYear()}-${pad2(w.getUTCMonth() + 1)}-${pad2(w.getUTCDate())}`;
}

function hcmDateTime(date: Date): string {
  const w = hcmWall(date);
  return `${hcmDateKey(date)} ${pad2(w.getUTCHours())}:${pad2(w.getUTCMinutes())}`;
}

function isoWeekKey(date: Date): string {
  const w = hcmWall(date);
  const day = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate());
  const weekday = (new Date(day).getUTCDay() + 6) % 7; // 周一 = 0
  const thursday = new Date(day - weekday * DAY_MS + 3 * DAY_MS);
  const isoYear = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(isoYear, 0, 1)) / (7 * DAY_MS)) + 1;
  return `${isoYear}-W${pad2(week)}`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function scoreRateOf(row: ResultAttemptRow): number | null {
  if (row.score === null) return null;
  const total = Number(row.paper.totalScore);
  if (!Number.isFinite(total) || total <= 0) return null;
  return (Number(row.score) / total) * 100;
}

function passedOf(row: ResultAttemptRow): boolean {
  if (row.passed !== null) return row.passed;
  if (row.score === null) return false;
  return Number(row.score) >= Number(row.paper.passScore);
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

type Lang = 'zh-CN' | 'vi-VN' | 'en-US';

@Injectable()
export class ExamResultService {
  constructor(
    private readonly repo: ExamResultRepository,
    private readonly deptService: DeptService,
  ) {}

  /** 统计汇总 */
  async summary(query: ExamResultQueryDto, auth: RequestAuth): Promise<ExamResultSummary> {
    const filter = await this.buildFilter(query, auth);
    const granularity: ExamResultGranularity =
      query.granularity ?? this.autoGranularity(filter.from, filter.to);

    const tasks = await this.repo.findTasks(filter);
    if (query.taskId && tasks.length === 0) {
      // 任务不存在、或不在数据范围 / 区间内：统一按「不可见」处理，避免探测
      throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `taskId=${query.taskId}`);
    }
    const taskIds = tasks.map((task) => task.id);
    const [participants, submitted, published] = await Promise.all([
      this.repo.findParticipants(taskIds, filter),
      this.repo.findSubmittedAttempts(taskIds, filter),
      this.repo.findPublishedAttempts(taskIds, filter),
    ]);

    return {
      range: {
        from: hcmDateKey(filter.from),
        to: hcmDateKey(filter.to),
        granularity,
      },
      kpi: this.buildKpi(participants, submitted, published),
      distribution: this.buildDistribution(published),
      trend: this.buildTrend(published, submitted, filter, granularity),
      byTask: this.buildByTask(tasks, participants, submitted, published),
    };
  }

  /** 成绩明细 CSV（UTF-8 BOM，Excel 可直接打开） */
  async exportCsv(
    query: ExamResultExportQueryDto,
    auth: RequestAuth,
  ): Promise<{ buffer: Buffer; filename: string; rowCount: number }> {
    const filter = await this.buildFilter(query, auth);
    const tasks = await this.repo.findTasks(filter);
    if (query.taskId && tasks.length === 0) {
      throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `taskId=${query.taskId}`);
    }
    const rows = await this.repo.findPublishedAttempts(
      tasks.map((task) => task.id),
      filter,
    );
    if (rows.length > MAX_EXPORT_ROWS) {
      throw new BizException(ERRORS.EXAM_RESULT_EXPORT_TOO_LARGE, `rows=${rows.length}`);
    }

    const lang = (query.lang ?? 'zh-CN') as Lang;
    const header = CSV_HEADERS[lang] ?? CSV_HEADERS['zh-CN'];
    const [yes, no] = CSV_PASS_TEXT[lang] ?? CSV_PASS_TEXT['zh-CN'];

    const lines: string[] = [header.map(csvCell).join(',')];
    for (const row of rows) {
      const rate = scoreRateOf(row);
      lines.push(
        [
          row.task.code,
          this.pickText(row.task, lang),
          row.paper.code,
          row.employee.employeeNo,
          row.employee.displayName,
          this.pickDept(row.employee.dept, lang),
          row.employee.positionName ?? '',
          row.score === null ? '' : Number(row.score).toFixed(2),
          Number(row.paper.totalScore).toFixed(2),
          rate === null ? '' : rate.toFixed(2),
          passedOf(row) ? yes : no,
          row.attemptNo,
          row.submittedAt ? hcmDateTime(row.submittedAt) : '',
          row.publishedAt ? hcmDateTime(row.publishedAt) : '',
          row.switchCount,
        ]
          .map(csvCell)
          .join(','),
      );
    }

    const stamp = hcmDateTime(new Date()).replace(/[-: ]/g, '');
    return {
      buffer: Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8'),
      filename: `exam-results-${stamp}.csv`,
      rowCount: rows.length,
    };
  }

  // ===================== 内部：筛选与口径 =====================

  private autoGranularity(from: Date, to: Date): ExamResultGranularity {
    const days = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1;
    return days > DAY_GRANULARITY_MAX_DAYS ? 'week' : 'day';
  }

  private async buildFilter(query: ExamResultQueryDto, auth: RequestAuth): Promise<ExamResultFilter> {
    const todayKey = hcmDateKey(new Date());
    const defaultFromKey = hcmDateKey(new Date(Date.now() - (DEFAULT_DAYS - 1) * DAY_MS));
    const toKey = query.to ?? todayKey;
    const fromKey = query.from ?? defaultFromKey;

    const from = new Date(`${fromKey}T00:00:00.000+07:00`);
    const to = new Date(`${toKey}T23:59:59.999+07:00`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw new BizException(ERRORS.EXAM_RESULT_RANGE_INVALID, `${fromKey}~${toKey}`);
    }
    const days = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS) {
      throw new BizException(ERRORS.EXAM_RESULT_RANGE_INVALID, `days=${days}`);
    }

    let deptIds: string[] | undefined;
    if (query.deptId) deptIds = await this.collectDeptSubtree(query.deptId, auth);
    if (deptIds && deptIds.length === 0) {
      // 请求的部门不在可见范围：按空集处理，不泄露组织是否存在
      return { from, to, scopeWhere: this.taskScopeWhere(auth.scope), taskId: query.taskId, deptIds, positionId: query.positionId };
    }

    // 数据范围（rule.md §4）：仅任务级收窄不够，成绩行本身也要落在本账号可见组织内，
    // 否则班组长会因为本班组有人参加某场考试而看到其他班组的成绩与通过率。
    let employeeId: string | undefined;
    if (!auth.scope.all) {
      if (auth.scope.deptIds.length > 0) {
        deptIds = deptIds ?? [...auth.scope.deptIds];
      } else if (auth.scope.selfEmployeeId) {
        employeeId = auth.scope.selfEmployeeId;
      } else {
        deptIds = [];
      }
    }

    return {
      from,
      to,
      scopeWhere: this.taskScopeWhere(auth.scope),
      taskId: query.taskId,
      deptIds,
      positionId: query.positionId,
      employeeId,
    };
  }

  /** 任务可见范围（与 M3-04 / M3-05 口径一致） */
  private taskScopeWhere(scope: ResolvedScope): Prisma.ExamTaskWhereInput | null {
    if (scope.all) return null;
    const or: Prisma.ExamTaskWhereInput[] = [];
    if (scope.deptIds.length > 0) {
      or.push({ targets: { some: { targetType: 'DEPT', deptId: { in: scope.deptIds } } } });
      or.push({ participants: { some: { employee: { is: { deptId: { in: scope.deptIds } } } } } });
    }
    if (scope.selfEmployeeId) {
      or.push({ participants: { some: { employeeId: scope.selfEmployeeId } } });
    }
    if (or.length === 0) return { id: { in: [] } };
    return { OR: or };
  }

  /** 组织子树 id 集合（只在本账号可见组织内展开） */
  private async collectDeptSubtree(rootId: string, auth: RequestAuth): Promise<string[]> {
    const depts = await this.deptService.flat(auth);
    if (!depts.some((dept) => dept.id === rootId)) return [];
    const children = new Map<string, string[]>();
    for (const dept of depts) {
      if (!dept.parentId) continue;
      const list = children.get(dept.parentId) ?? [];
      list.push(dept.id);
      children.set(dept.parentId, list);
    }
    const result: string[] = [];
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      result.push(current);
      queue.push(...(children.get(current) ?? []));
    }
    return result;
  }

  // ===================== 内部：聚合 =====================

  /** 同人同任务只取最新一次已发布成绩 */
  private latestPublished(rows: ResultAttemptRow[]): ResultAttemptRow[] {
    const latest = new Map<string, ResultAttemptRow>();
    for (const row of rows) {
      if (row.score === null) continue;
      const key = `${row.taskId}:${row.employeeId}`;
      if (!latest.has(key)) latest.set(key, row); // rows 已按 publishedAt desc, attemptNo desc
    }
    return [...latest.values()];
  }

  private buildKpi(
    participants: ResultParticipantRow[],
    submitted: ResultAttemptRow[],
    published: ResultAttemptRow[],
  ): ExamResultKpi {
    const participantKeys = new Set(participants.map((p) => `${p.taskId}:${p.employeeId}`));
    const attemptedKeys = new Set(submitted.map((row) => `${row.taskId}:${row.employeeId}`));
    const sample = this.latestPublished(published);

    const scores = sample.map((row) => Number(row.score));
    const rates = sample.map((row) => scoreRateOf(row)).filter((value): value is number => value !== null);
    const passed = sample.filter((row) => passedOf(row)).length;

    return {
      participantCount: participantKeys.size,
      attemptedCount: attemptedKeys.size,
      attemptCount: submitted.length,
      attendanceRate:
        participantKeys.size === 0 ? 0 : round2((attemptedKeys.size / participantKeys.size) * 100),
      publishedCount: sample.length,
      passRate: sample.length === 0 ? 0 : round2((passed / sample.length) * 100),
      avgScore: scores.length === 0 ? 0 : round2(scores.reduce((a, b) => a + b, 0) / scores.length),
      avgScoreRate: rates.length === 0 ? 0 : round2(rates.reduce((a, b) => a + b, 0) / rates.length),
      maxScore: scores.length === 0 ? 0 : round2(Math.max(...scores)),
      minScore: scores.length === 0 ? 0 : round2(Math.min(...scores)),
      pendingPublishCount: submitted.filter((row) => row.publishedAt === null).length,
    };
  }

  private buildDistribution(published: ResultAttemptRow[]): {
    scoreRate: ExamResultScoreBucket[];
    pass: { passed: number; failed: number };
  } {
    const sample = this.latestPublished(published);
    const buckets: ExamResultScoreBucket[] = SCORE_BUCKETS.map((bucket) => ({ bucket: bucket.key, count: 0 }));
    let passed = 0;
    let failed = 0;
    for (const row of sample) {
      const rate = scoreRateOf(row);
      if (rate === null) continue;
      const index = SCORE_BUCKETS.findIndex((bucket) => rate >= bucket.min && rate < bucket.max);
      if (index >= 0) buckets[index].count += 1;
      if (passedOf(row)) passed += 1;
      else failed += 1;
    }
    return { scoreRate: buckets, pass: { passed, failed } };
  }

  /** 趋势：按发布时间分桶，空桶补 0，便于前端直接画图 */
  private buildTrend(
    published: ResultAttemptRow[],
    submitted: ResultAttemptRow[],
    filter: ExamResultFilter,
    granularity: ExamResultGranularity,
  ): ExamResultTrendPoint[] {
    const keyOf = (date: Date) => (granularity === 'day' ? hcmDateKey(date) : isoWeekKey(date));
    const sample = this.latestPublished(published);

    const points = new Map<string, { startDate: string; attemptCount: number; publishedCount: number; passed: number; rateSum: number; rateCount: number }>();
    const ensure = (key: string, date: Date) => {
      let point = points.get(key);
      if (!point) {
        point = { startDate: hcmDateKey(date), attemptCount: 0, publishedCount: 0, passed: 0, rateSum: 0, rateCount: 0 };
        points.set(key, point);
      }
      return point;
    };

    // 区间内所有桶先建好（含无数据的天/周）
    for (let cursor = new Date(filter.from); cursor <= filter.to; cursor = new Date(cursor.getTime() + DAY_MS)) {
      ensure(keyOf(cursor), cursor);
    }

    for (const row of submitted) {
      if (!row.submittedAt) continue;
      const key = keyOf(row.submittedAt);
      if (points.has(key)) points.get(key)!.attemptCount += 1;
    }
    for (const row of sample) {
      if (!row.publishedAt) continue;
      const key = keyOf(row.publishedAt);
      const point = points.get(key);
      if (!point) continue;
      point.publishedCount += 1;
      if (passedOf(row)) point.passed += 1;
      const rate = scoreRateOf(row);
      if (rate !== null) {
        point.rateSum += rate;
        point.rateCount += 1;
      }
    }

    return [...points.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([bucket, point]) => ({
        bucket,
        startDate: point.startDate,
        attemptCount: point.attemptCount,
        publishedCount: point.publishedCount,
        passRate: point.publishedCount === 0 ? 0 : round2((point.passed / point.publishedCount) * 100),
        avgScoreRate: point.rateCount === 0 ? 0 : round2(point.rateSum / point.rateCount),
      }));
  }

  private buildByTask(
    tasks: Array<{
      id: string;
      code: string;
      titleZh: string;
      titleVi: string;
      titleEn: string | null;
      paper: { code: string; totalScore: unknown; passScore: unknown };
    }>,
    participants: ResultParticipantRow[],
    submitted: ResultAttemptRow[],
    published: ResultAttemptRow[],
  ): ExamResultTaskRow[] {
    const taskMap = new Map(tasks.map((task) => [task.id, task]));
    const sample = this.latestPublished(published);

    const rows = new Map<string, ExamResultTaskRow>();
    const ensure = (taskId: string): ExamResultTaskRow => {
      let row = rows.get(taskId);
      if (!row) {
        const task = taskMap.get(taskId);
        row = {
          taskId,
          code: task?.code ?? '',
          titleZh: task?.titleZh ?? '',
          titleVi: task?.titleVi ?? '',
          titleEn: task?.titleEn ?? null,
          paperCode: task?.paper.code ?? '',
          totalScore: Number(task?.paper.totalScore ?? 0),
          passScore: Number(task?.paper.passScore ?? 0),
          participantCount: 0,
          attemptedCount: 0,
          attemptCount: 0,
          publishedCount: 0,
          passRate: 0,
          avgScore: 0,
          avgScoreRate: 0,
          lastPublishedAt: null,
        };
        rows.set(taskId, row);
      }
      return row;
    };

    for (const task of tasks) ensure(task.id);

    const participantKeys = new Map<string, Set<string>>();
    for (const item of participants) {
      const set = participantKeys.get(item.taskId) ?? new Set<string>();
      set.add(item.employeeId);
      participantKeys.set(item.taskId, set);
    }
    for (const [taskId, set] of participantKeys) ensure(taskId).participantCount = set.size;

    const submittedKeys = new Map<string, Set<string>>();
    for (const item of submitted) {
      const set = submittedKeys.get(item.taskId) ?? new Set<string>();
      set.add(item.employeeId);
      submittedKeys.set(item.taskId, set);
      ensure(item.taskId).attemptCount += 1;
    }
    for (const [taskId, set] of submittedKeys) ensure(taskId).attemptedCount = set.size;

    const sums = new Map<string, { score: number; passed: number; rateSum: number }>();
    for (const item of sample) {
      const row = ensure(item.taskId);
      row.publishedCount += 1;
      const rate = scoreRateOf(item);
      if (rate !== null) row.avgScoreRate += rate; // 先累加，最后求平均
      const sum = sums.get(item.taskId) ?? { score: 0, passed: 0, rateSum: 0 };
      sum.score += Number(item.score);
      if (passedOf(item)) sum.passed += 1;
      if (rate !== null) sum.rateSum += rate;
      sums.set(item.taskId, sum);
      if (item.publishedAt) {
        const current = row.lastPublishedAt ? new Date(row.lastPublishedAt) : null;
        if (!current || item.publishedAt > current) row.lastPublishedAt = item.publishedAt.toISOString();
      }
    }
    for (const [taskId, row] of rows) {
      const sum = sums.get(taskId);
      if (!sum || row.publishedCount === 0) {
        row.avgScore = 0;
        row.avgScoreRate = 0;
        row.passRate = 0;
        continue;
      }
      row.avgScore = round2(sum.score / row.publishedCount);
      row.avgScoreRate = round2(sum.rateSum / row.publishedCount);
      row.passRate = round2((sum.passed / row.publishedCount) * 100);
    }

    return [...rows.values()]
      .filter((row) => row.participantCount > 0 || row.attemptCount > 0 || row.publishedCount > 0)
      .sort((a, b) => {
        const at = a.lastPublishedAt ?? '';
        const bt = b.lastPublishedAt ?? '';
        if (at !== bt) return bt.localeCompare(at);
        return b.publishedCount - a.publishedCount;
      })
      .slice(0, MAX_TASK_ROWS);
  }

  private pickText(
    target: { titleZh: string; titleVi: string; titleEn: string | null },
    lang: Lang,
  ): string {
    if (lang === 'vi-VN') return target.titleVi || target.titleZh;
    if (lang === 'en-US') return target.titleEn || target.titleZh;
    return target.titleZh;
  }

  private pickDept(
    dept: { nameZh: string; nameVi: string; nameEn: string | null } | null,
    lang: Lang,
  ): string {
    if (!dept) return '';
    if (lang === 'vi-VN') return dept.nameVi || dept.nameZh;
    if (lang === 'en-US') return dept.nameEn || dept.nameZh;
    return dept.nameZh;
  }
}