import { Injectable } from '@nestjs/common';
import {
  ERRORS,
  type ExamAnalyticsDimension,
  type ExamKnowledgeHeatmapCell,
  type ExamKnowledgeHeatmapColumn,
  type ExamKnowledgeHeatmapRow,
  type ExamKnowledgeHeatmapSummary,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { DeptService } from '../dept/dept.service';
import { examTaskScopeWhere } from '../exam-shared/exam-scope.util';
import type { ExamKnowledgeHeatmapQueryDto } from './dto/exam-analytics.dto';
import { ANALYTICS_DIMENSIONS } from './dto/exam-analytics.dto';
import {
  ExamAnalyticsRepository,
  type HeatmapAttemptRow,
  type HeatmapKnowledgePointRow,
} from './exam-analytics.repository';

const HCM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 默认区间：近 90 天（含当日） */
const DEFAULT_DAYS = 90;
/** 区间上限：366 天，与 M4-01 一致 */
const MAX_RANGE_DAYS = 366;
/** 样本充足阈值默认值 */
const DEFAULT_MIN_SAMPLE = 3;
/** 明细上限：超过则报 4051，避免一次拉全库 */
const MAX_DETAIL_ROWS = 20_000;
/** 薄弱知识点判定线（得分率 < 60%） */
const WEAK_RATE = 60;
/** 薄弱榜条数 */
const WEAK_TOP_N = 10;

/** 题型 / 难度的三语标签（与前端 exam.ts 的 type / difficulty 词条保持一致） */
const TYPE_LABELS: Record<string, [string, string, string]> = {
  SINGLE_CHOICE: ['单选题', 'Một đáp án', 'Single choice'],
  MULTIPLE_CHOICE: ['多选题', 'Nhiều đáp án', 'Multiple choice'],
  TRUE_FALSE: ['判断题', 'Đúng / Sai', 'True / false'],
  FILL_BLANK: ['填空题', 'Điền khuyết', 'Fill in the blank'],
  SHORT_ANSWER: ['简答题', 'Trả lời ngắn', 'Short answer'],
  PRACTICAL: ['实操题', 'Thực hành', 'Practical'],
};

const TYPE_ORDER = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK', 'SHORT_ANSWER', 'PRACTICAL'];

const DIFFICULTY_LABELS: Record<string, [string, string, string]> = {
  EASY: ['简单', 'Dễ', 'Easy'],
  MEDIUM: ['中等', 'Trung bình', 'Medium'],
  HARD: ['困难', 'Khó', 'Hard'],
};

const DIFFICULTY_ORDER = ['EASY', 'MEDIUM', 'HARD'];

const UNKNOWN_COLUMN_KEY = '__none__';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function hcmDateKey(date: Date): string {
  const wall = new Date(date.getTime() + HCM_OFFSET_MS);
  return `${wall.getUTCFullYear()}-${pad2(wall.getUTCMonth() + 1)}-${pad2(wall.getUTCDate())}`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function rateOf(got: number, full: number): number {
  if (!Number.isFinite(full) || full <= 0) return 0;
  return round2((got / full) * 100);
}

/** 累加器：一行 × 一列 */
interface Bucket {
  answeredCount: number;
  perfectCount: number;
  scoreSum: number;
  fullScoreSum: number;
}

function emptyBucket(): Bucket {
  return { answeredCount: 0, perfectCount: 0, scoreSum: 0, fullScoreSum: 0 };
}

/**
 * 知识点掌握热力图（M4-02）。
 *
 * 口径（与 M4-01 成绩统计同源）：
 * - 样本 = `publishedAt` 落在区间内且 `gradingStatus = GRADED` 的成绩，同人同任务取最新一次；
 * - 部门按员工主档当前 `deptId`，部门筛选走子树；
 * - 单题得分率 = Σ本题得分 ÷ Σ本卷题位分值；未判分按 0 计；
 * - 一题多标签各自独立计分，不摊分；未打标签的题目不进矩阵，只在 KPI 反映；
 * - 明细条数 < `minSample` 的单元格标「样本不足」。
 */
@Injectable()
export class ExamAnalyticsService {
  constructor(
    private readonly repo: ExamAnalyticsRepository,
    private readonly deptService: DeptService,
  ) {}

  async knowledgeHeatmap(
    query: ExamKnowledgeHeatmapQueryDto,
    auth: RequestAuth,
  ): Promise<ExamKnowledgeHeatmapSummary> {
    const { from, to, fromKey, toKey, deptIds, employeeId } = await this.buildFilter(query, auth);
    const dimension = this.resolveDimension(query.dimension);
    const minSample = query.minSample ?? DEFAULT_MIN_SAMPLE;

    // 指定任务时必须存在且落在数据范围内，否则 4005（不存在与不可见统一处理，避免探测；
    // 与 M4-01 成绩统计、M3 阅卷同口径）
    const scopeWhere = examTaskScopeWhere(auth.scope);
    if (query.taskId && !(await this.repo.existsVisibleTask(query.taskId, scopeWhere))) {
      throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `taskId=${query.taskId}`);
    }

    const attemptRows = await this.repo.findAttemptRows({
      from,
      to,
      scopeWhere,
      taskId: query.taskId,
      deptIds,
      employeeId,
      positionId: query.positionId,
    });

    // 同人同任务只取最新一次（repository 已按 publishedAt desc, attemptNo desc 排序）
    const latest = new Map<string, HeatmapAttemptRow>();
    for (const row of attemptRows) {
      const key = `${row.taskId}:${row.employeeId}`;
      if (!latest.has(key)) latest.set(key, row);
    }

    const attempts = Array.from(latest.values());
    const detailCount = attempts.reduce((sum, row) => sum + row.answers.length, 0);
    if (detailCount > MAX_DETAIL_ROWS) {
      throw new BizException(ERRORS.EXAM_RESULT_EXPORT_TOO_LARGE, `details=${detailCount}`);
    }

    const [knowledgePoints, paperQuestions, questionMeta, questionCounts] = await Promise.all([
      this.repo.findKnowledgePoints(),
      this.repo.findPaperQuestions(Array.from(new Set(attempts.map((row) => row.paperId)))),
      this.repo.findQuestionMeta(
        Array.from(new Set(attempts.flatMap((row) => row.answers.map((answer) => answer.questionId)))),
      ),
      this.repo.countQuestions(),
    ]);

    const paperQuestionScore = new Map(paperQuestions.map((row) => [row.id, Number(row.score)]));
    const metaById = new Map(questionMeta.map((row) => [row.id, row]));
    const kpIds = new Set(knowledgePoints.map((row) => row.id));

    // 行累加器（知识点）/ 单元格累加器（行 × 列）
    const rowBuckets = new Map<string, Bucket>();
    const cellBuckets = new Map<string, Bucket>();
    const questionIdsByKp = new Map<string, Set<string>>();
    const columnAnswered = new Map<string, number>();
    const columnLabels = new Map<string, { labelZh: string; labelVi: string; labelEn: string | null }>();

    let untaggedAnsweredCount = 0;
    let perfectAnsweredCount = 0;
    let scoreSumAll = 0;
    let fullScoreSumAll = 0;

    for (const attempt of attempts) {
      for (const answer of attempt.answers) {
        const full = paperQuestionScore.get(answer.paperQuestionId);
        if (full === undefined) continue;
        const got = answer.score === null ? 0 : Number(answer.score);
        const perfect = got === full && full > 0;

        scoreSumAll += got;
        fullScoreSumAll += full;
        if (perfect) perfectAnsweredCount += 1;

        const column = this.columnOf(dimension, attempt, answer.questionId, metaById);
        if (!column) continue;
        if (!columnLabels.has(column.key)) {
          columnLabels.set(column.key, { labelZh: column.labelZh, labelVi: column.labelVi, labelEn: column.labelEn });
        }
        columnAnswered.set(column.key, (columnAnswered.get(column.key) ?? 0) + 1);

        const meta = metaById.get(answer.questionId);
        const kpList = (meta?.knowledgePointIds ?? []).filter((id) => kpIds.has(id));
        if (kpList.length === 0) {
          untaggedAnsweredCount += 1;
          continue;
        }

        for (const kpId of kpList) {
          const rowBucket = rowBuckets.get(kpId) ?? emptyBucket();
          rowBucket.answeredCount += 1;
          rowBucket.scoreSum += got;
          rowBucket.fullScoreSum += full;
          if (perfect) rowBucket.perfectCount += 1;
          rowBuckets.set(kpId, rowBucket);

          const cellKey = `${kpId}|${column.key}`;
          const cellBucket = cellBuckets.get(cellKey) ?? emptyBucket();
          cellBucket.answeredCount += 1;
          cellBucket.scoreSum += got;
          cellBucket.fullScoreSum += full;
          if (perfect) cellBucket.perfectCount += 1;
          cellBuckets.set(cellKey, cellBucket);

          const questionSet = questionIdsByKp.get(kpId) ?? new Set<string>();
          questionSet.add(answer.questionId);
          questionIdsByKp.set(kpId, questionSet);
        }
      }
    }

    const rows: ExamKnowledgeHeatmapRow[] = knowledgePoints.map((kp) => this.toRow(kp, rowBuckets, questionIdsByKp, minSample));
    const columns: ExamKnowledgeHeatmapColumn[] = this.orderColumns(dimension, columnLabels).map((column) => ({
      key: column.key,
      labelZh: column.labelZh,
      labelVi: column.labelVi,
      labelEn: column.labelEn,
      answeredCount: columnAnswered.get(column.key) ?? 0,
    }));

    const cells: ExamKnowledgeHeatmapCell[] = [];
    for (const [key, bucket] of cellBuckets) {
      const [rowKey, colKey] = key.split('|');
      cells.push({
        rowKey,
        colKey,
        answeredCount: bucket.answeredCount,
        scoreSum: round2(bucket.scoreSum),
        fullScoreSum: round2(bucket.fullScoreSum),
        scoreRate: rateOf(bucket.scoreSum, bucket.fullScoreSum),
        correctRate: bucket.answeredCount === 0 ? 0 : round2((bucket.perfectCount / bucket.answeredCount) * 100),
        sampleEnough: bucket.answeredCount >= minSample,
      });
    }

    const weakKnowledgePointCount = rows.filter(
      (row) => row.answeredCount > 0 && row.scoreRate < WEAK_RATE,
    ).length;

    const weakest = rows
      .filter((row) => row.answeredCount > 0)
      .sort((a, b) => {
        if (a.sampleEnough !== b.sampleEnough) return a.sampleEnough ? -1 : 1;
        if (a.scoreRate !== b.scoreRate) return a.scoreRate - b.scoreRate;
        return b.answeredCount - a.answeredCount;
      })
      .slice(0, WEAK_TOP_N);

    return {
      range: { from: fromKey, to: toKey },
      dimension,
      minSample,
      kpi: {
        knowledgePointCount: knowledgePoints.length,
        questionCount: questionCounts.questionCount,
        taggedQuestionCount: questionCounts.taggedQuestionCount,
        answeredCount: detailCount,
        avgScoreRate: rateOf(scoreSumAll, fullScoreSumAll),
        avgCorrectRate: detailCount === 0 ? 0 : round2((perfectAnsweredCount / detailCount) * 100),
        weakKnowledgePointCount,
        untaggedAnsweredCount,
        tagCoverage:
          detailCount === 0 ? 0 : round2(((detailCount - untaggedAnsweredCount) / detailCount) * 100),
      },
      rows,
      columns,
      cells,
      weakest,
    };
  }

  // ===================== 内部：口径 =====================

  /** 对比维度：默认 dept，非法值 → 4052 */
  private resolveDimension(raw?: string): ExamAnalyticsDimension {
    if (!raw) return 'dept';
    if ((ANALYTICS_DIMENSIONS as readonly string[]).includes(raw)) {
      return raw as ExamAnalyticsDimension;
    }
    throw new BizException(ERRORS.EXAM_ANALYTICS_DIMENSION_INVALID, `dimension=${raw}`);
  }

  private toRow(
    kp: HeatmapKnowledgePointRow,
    rowBuckets: Map<string, Bucket>,
    questionIdsByKp: Map<string, Set<string>>,
    minSample: number,
  ): ExamKnowledgeHeatmapRow {
    const bucket = rowBuckets.get(kp.id) ?? emptyBucket();
    return {
      knowledgePointId: kp.id,
      code: kp.code,
      nameZh: kp.nameZh,
      nameVi: kp.nameVi,
      nameEn: kp.nameEn,
      questionCount: questionIdsByKp.get(kp.id)?.size ?? 0,
      answeredCount: bucket.answeredCount,
      scoreRate: rateOf(bucket.scoreSum, bucket.fullScoreSum),
      correctRate: bucket.answeredCount === 0 ? 0 : round2((bucket.perfectCount / bucket.answeredCount) * 100),
      sampleEnough: bucket.answeredCount >= minSample,
    };
  }

  private columnOf(
    dimension: ExamAnalyticsDimension,
    attempt: HeatmapAttemptRow,
    questionId: string,
    metaById: Map<string, { type: string; difficulty: string }>,
  ): { key: string; labelZh: string; labelVi: string; labelEn: string | null } | null {
    if (dimension === 'dept') {
      const dept = attempt.employee.dept;
      if (!dept) return { key: UNKNOWN_COLUMN_KEY, labelZh: '未分配部门', labelVi: 'Chưa phân bổ', labelEn: 'Unassigned' };
      return { key: dept.id, labelZh: dept.nameZh, labelVi: dept.nameVi, labelEn: dept.nameEn };
    }
    if (dimension === 'task') {
      return {
        key: attempt.task.id,
        labelZh: `${attempt.task.code} ${attempt.task.titleZh}`,
        labelVi: `${attempt.task.code} ${attempt.task.titleVi}`,
        labelEn: attempt.task.titleEn ? `${attempt.task.code} ${attempt.task.titleEn}` : null,
      };
    }
    const meta = metaById.get(questionId);
    if (!meta) return null;
    if (dimension === 'type') {
      const labels = TYPE_LABELS[meta.type] ?? [meta.type, meta.type, meta.type];
      return { key: meta.type, labelZh: labels[0], labelVi: labels[1], labelEn: labels[2] };
    }
    const labels = DIFFICULTY_LABELS[meta.difficulty] ?? [meta.difficulty, meta.difficulty, meta.difficulty];
    return { key: meta.difficulty, labelZh: labels[0], labelVi: labels[1], labelEn: labels[2] };
  }

  /** 列顺序：部门按名称、任务按编号、题型 / 难度按枚举固定顺序 */
  private orderColumns(
    dimension: ExamAnalyticsDimension,
    labels: Map<string, { labelZh: string; labelVi: string; labelEn: string | null }>,
  ): { key: string; labelZh: string; labelVi: string; labelEn: string | null }[] {
    const entries = Array.from(labels.entries()).map(([key, label]) => ({ key, ...label }));
    entries.sort((a, b) => {
      if (dimension === 'type' || dimension === 'difficulty') {
        const order = dimension === 'type' ? TYPE_ORDER : DIFFICULTY_ORDER;
        const ai = order.indexOf(a.key);
        const bi = order.indexOf(b.key);
        if (ai !== bi) return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi);
      }
      return a.labelZh.localeCompare(b.labelZh, 'zh-CN');
    });
    return entries;
  }

  private async buildFilter(
    query: ExamKnowledgeHeatmapQueryDto,
    auth: RequestAuth,
  ): Promise<{
    from: Date;
    to: Date;
    fromKey: string;
    toKey: string;
    deptIds?: string[];
    employeeId?: string;
  }> {
    const todayKey = hcmDateKey(new Date());
    const defaultFromKey = hcmDateKey(new Date(Date.now() - (DEFAULT_DAYS - 1) * DAY_MS));
    const toKey = query.to ?? todayKey;
    const fromKey = query.from ?? defaultFromKey;

    const from = new Date(`${fromKey}T00:00:00.000+07:00`);
    const to = new Date(`${toKey}T23:59:59.999+07:00`);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) {
      throw new BizException(ERRORS.EXAM_RESULT_RANGE_INVALID, `from=${fromKey} to=${toKey}`);
    }
    if (from.getTime() > to.getTime()) {
      throw new BizException(ERRORS.EXAM_RESULT_RANGE_INVALID, `from=${fromKey} to=${toKey}`);
    }
    const days = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS) {
      throw new BizException(ERRORS.EXAM_RESULT_RANGE_INVALID, `days=${days}`);
    }

    let deptIds: string[] | undefined;
    if (query.deptId) {
      deptIds = await this.collectDeptSubtree(query.deptId, auth);
    } else if (!auth.scope.all) {
      deptIds = auth.scope.deptIds;
    }

    // 仅本人范围：只算本人（方案 §3.1）
    const employeeId =
      !auth.scope.all && (deptIds === undefined || deptIds.length === 0)
        ? auth.scope.selfEmployeeId ?? undefined
        : undefined;

    return { from, to, fromKey, toKey, deptIds, employeeId };
  }

  /** 部门子树（只在本账号可见组织内展开；越权视为不存在） */
  private async collectDeptSubtree(rootId: string, auth: RequestAuth): Promise<string[]> {
    const depts = await this.deptService.flat(auth);
    if (!depts.some((dept) => dept.id === rootId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, `deptId=${rootId}`);
    }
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
}