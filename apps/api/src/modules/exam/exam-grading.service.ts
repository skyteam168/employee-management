import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ERRORS } from '@em/shared';
import type {
  ExamAttemptGradingStatus,
  ExamGradingDetail,
  ExamGradingListItem,
  ExamGradingPublishResult,
  ExamGradingQuestionItem,
  ExamGradingSaveResult,
  ExamGradingStatusFilter,
  ExamGradingSummary,
  ExamQuestionType,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth, ResolvedScope } from '../../core/context/auth-context';
import type {
  ExamGradingPublishDto,
  ExamGradingQueryDto,
  ExamGradingScoreItemDto,
} from './dto/exam-grading.dto';
import {
  ExamGradingRepository,
  type AutoScoreWrite,
  type GradingAttemptRow,
  type GradingListRow,
  type GradingQuestionRow,
} from './exam-grading.repository';
import { ExamAttemptRepository } from './exam-attempt.repository';

const DEFAULT_PAGE_SIZE = 20;

/** 客观题（自动判分）：选项题 + 填空题 */
const OBJECTIVE_TYPES: ExamQuestionType[] = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK'];

type TaskRow = NonNullable<Awaited<ReturnType<ExamGradingRepository['findTask']>>>;

const iso = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);

/** 保留两位小数（判分一律按两位存，避免浮点尾巴） */
const round2 = (value: number): number => Math.round(value * 100) / 100;

function isObjective(type: ExamQuestionType): boolean {
  return OBJECTIVE_TYPES.includes(type);
}

/**
 * 判分与阅卷（M3-06）。
 * 口径：
 * 1) 客观题自动判分——选项题按正确键集合全等（单选/判断单键；多选不设部分分），
 *    填空题按「命中空数 / 总空数 × 本题分值」给分（trim + 忽略大小写），未作答记 0；
 * 2) 简答题与实操题必须人工评分，可写评语；学员未作答也可打分（补一行 `answerJson='{}'`）；
 * 3) 卷内每题都有分数才置 `GRADED` 并算总分（Σ 每题得分）与及格（总分 ≥ 试卷及格线）；
 * 4) 自动判分可重复执行，只重算自动分（`autoGraded=true`），人工分不覆盖；
 * 5) 成绩发布只对 `GRADED` 生效，发布后员工端才可见分数，且不可撤回（阅卷锁定）。
 */
@Injectable()
export class ExamGradingService {
  constructor(
    private readonly repo: ExamGradingRepository,
    private readonly attemptRepo: ExamAttemptRepository,
  ) {}

  // ===================== 阅卷工作台 =====================

  /** 指标卡：口径与列表一致（同一任务、同一数据范围、按人取最新一次） */
  async summary(taskId: string, auth: RequestAuth): Promise<ExamGradingSummary> {
    const task = await this.assertTaskVisible(taskId, auth);
    const rows = await this.loadLatestRows(task.id);
    const inProgressCount = await this.repo.countInProgress(task.id);
    return this.buildSummary(rows, inProgressCount);
  }

  /** 阅卷列表：按人取最新一次作答，支持状态与关键字筛选 */
  async list(
    query: ExamGradingQueryDto,
    auth: RequestAuth,
  ): Promise<{
    summary: ExamGradingSummary;
    items: ExamGradingListItem[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;

    const task = await this.assertTaskVisible(query.taskId, auth);
    const rows = await this.loadLatestRows(task.id);
    const questions = await this.repo.questionsOfPaper(task.paper.id);
    const pendingMap = this.pendingManualMap(rows, questions);
    const inProgressCount = await this.repo.countInProgress(task.id);

    const keyword = (query.keyword ?? '').trim().toLowerCase();
    const filtered = rows
      .map((row) => this.toListItem(row, task, questions, pendingMap))
      .filter((item) => this.matchStatus(item, query.status))
      .filter((item) => {
        if (!keyword) return true;
        return item.employeeNo.toLowerCase().includes(keyword) || item.employeeName.toLowerCase().includes(keyword);
      });

    const start = (page - 1) * pageSize;
    return {
      summary: this.buildSummary(rows, inProgressCount),
      items: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
    };
  }

  /** 阅卷详情：学员作答 + 标准答案 + 解析 + 评分表（仅阅卷权限可见） */
  async detail(attemptId: string, auth: RequestAuth): Promise<ExamGradingDetail> {
    const initial = await this.repo.findAttempt(attemptId);
    if (!initial) throw new BizException(ERRORS.EXAM_ATTEMPT_NOT_FOUND, `id=${attemptId}`);
    await this.assertTaskVisible(initial.taskId, auth);

    // 打开详情即补齐客观题自动判分（超时卷没有交卷钩子，靠这里与列表补齐）
    await this.recomputeAuto(attemptId, new Date());

    const attempt = await this.repo.findAttempt(attemptId);
    if (!attempt) throw new BizException(ERRORS.EXAM_ATTEMPT_NOT_FOUND, `id=${attemptId}`);
    const questions = await this.repo.questionsOfPaper(attempt.paperId);
    const names = await this.repo.graderNames(attempt.answers.map((answer) => answer.gradedBy ?? '').filter(Boolean));
    const items = this.toQuestionItems(attempt, questions, names);

    return {
      attemptId: attempt.id,
      taskId: attempt.taskId,
      taskCode: attempt.task.code,
      taskTitleZh: attempt.task.titleZh,
      taskTitleVi: attempt.task.titleVi,
      employeeNo: attempt.employee.employeeNo,
      employeeName: attempt.employee.displayName,
      deptName: attempt.employee.dept?.nameZh ?? null,
      positionName: attempt.employee.position?.nameZh ?? null,
      attemptNo: attempt.attemptNo,
      status: attempt.status,
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: iso(attempt.submittedAt),
      answeredCount: attempt.answeredCount,
      questionCount: questions.length,
      objectiveScore: attempt.objectiveScore === null ? null : Number(attempt.objectiveScore),
      score: attempt.score === null ? null : Number(attempt.score),
      totalScore: Number(attempt.paper.totalScore),
      passScore: Number(attempt.paper.passScore),
      passed: attempt.passed,
      gradingStatus: attempt.gradingStatus as ExamAttemptGradingStatus,
      gradedAt: iso(attempt.gradedAt),
      gradedByName: attempt.gradedBy ? (names.get(attempt.gradedBy) ?? null) : null,
      publishedAt: iso(attempt.publishedAt),
      pendingManualCount: items.filter((item) => !isObjective(item.type) && item.gotScore === null).length,
      questions: items,
    };
  }

  // ===================== 主观题人工评分 =====================

  /** 保存人工评分：只收简答 / 实操题，分值 0..本题分值，评语 ≤ 500 字 */
  async saveScores(
    attemptId: string,
    items: ExamGradingScoreItemDto[],
    auth: RequestAuth,
  ): Promise<ExamGradingSaveResult> {
    const attempt = await this.repo.findAttempt(attemptId);
    if (!attempt) throw new BizException(ERRORS.EXAM_ATTEMPT_NOT_FOUND, `id=${attemptId}`);
    await this.assertTaskVisible(attempt.taskId, auth);
    if (attempt.status === 'IN_PROGRESS') {
      throw new BizException(ERRORS.EXAM_GRADING_ATTEMPT_INVALID, `status=${attempt.status}`);
    }
    if (attempt.publishedAt) {
      throw new BizException(ERRORS.EXAM_GRADING_PUBLISHED, `id=${attemptId}`);
    }

    const questions = await this.repo.questionsOfPaper(attempt.paperId);
    const byPaperQuestion = new Map(questions.map((question) => [question.id, question]));
    const now = new Date();
    const writes = items.map((item) => {
      const question = byPaperQuestion.get(item.paperQuestionId);
      if (!question) {
        throw new BizException(ERRORS.EXAM_GRADING_QUESTION_MISMATCH, `pq=${item.paperQuestionId}`);
      }
      if (isObjective(question.question.type)) {
        throw new BizException(
          ERRORS.EXAM_GRADING_QUESTION_MISMATCH,
          `pq=${item.paperQuestionId} 客观题由系统判分，不接受人工改分`,
        );
      }
      const max = Number(question.score);
      const score = round2(Number(item.score));
      if (!Number.isFinite(score) || score < 0 || score > max) {
        throw new BizException(
          ERRORS.EXAM_GRADING_SCORE_INVALID,
          `pq=${item.paperQuestionId} score=${item.score} max=${max}`,
        );
      }
      const comment = (item.comment ?? '').trim();
      if (comment.length > 500) {
        throw new BizException(ERRORS.EXAM_GRADING_SCORE_INVALID, `pq=${item.paperQuestionId} 评语超长`);
      }
      return {
        paperQuestionId: question.id,
        questionId: question.questionId,
        score,
        comment: comment === '' ? null : comment,
      };
    });

    await this.repo.upsertManualScores(attemptId, writes, now, auth.userId);
    const aggregate = await this.recomputeAuto(attemptId, now, auth.userId);

    return {
      attemptId,
      gradingStatus: aggregate.graded ? 'GRADED' : 'PENDING',
      score: aggregate.score,
      passed: aggregate.passed,
      pendingManualCount: aggregate.pendingManualCount,
      graded: aggregate.graded,
    };
  }

  // ===================== 成绩发布 =====================

  /** 单份发布：仅判分完成且未发布 */
  async publish(attemptId: string, auth: RequestAuth): Promise<ExamGradingPublishResult> {
    const attempt = await this.repo.findAttempt(attemptId);
    if (!attempt) throw new BizException(ERRORS.EXAM_ATTEMPT_NOT_FOUND, `id=${attemptId}`);
    await this.assertTaskVisible(attempt.taskId, auth);
    if (attempt.publishedAt) {
      throw new BizException(ERRORS.EXAM_GRADING_PUBLISHED, `id=${attemptId}`);
    }
    if (attempt.gradingStatus !== 'GRADED') {
      throw new BizException(ERRORS.EXAM_GRADING_INCOMPLETE, `id=${attemptId}`);
    }
    const published = await this.repo.publishOne(attemptId, auth.userId, new Date());
    return { published: published ? 1 : 0, skipped: published ? 0 : 1 };
  }

  /** 批量发布：按任务一键发布，或勾选 attemptIds（逐任务复判数据范围） */
  async publishBatch(dto: ExamGradingPublishDto, auth: RequestAuth): Promise<ExamGradingPublishResult> {
    const now = new Date();
    if (dto.taskId) {
      const task = await this.assertTaskVisible(dto.taskId, auth);
      await this.ensureAutoGraded(task.id);
      return this.repo.publishByTask(task.id, auth.userId, now);
    }

    const attemptIds = Array.from(new Set(dto.attemptIds ?? []));
    if (attemptIds.length === 0) {
      throw new BizException(ERRORS.EXAM_GRADING_SCORE_INVALID, 'taskId 与 attemptIds 至少给一个');
    }
    const attempts = (await Promise.all(attemptIds.map((id) => this.repo.findAttempt(id)))).filter(
      (row): row is GradingAttemptRow => Boolean(row),
    );
    const taskIds = Array.from(new Set(attempts.map((row) => row.taskId)));
    const visible = new Set<string>();
    for (const taskId of taskIds) {
      if (await this.repo.taskVisible(taskId, this.taskScopeWhere(auth.scope))) visible.add(taskId);
    }
    const allowed = attempts.filter((row) => visible.has(row.taskId)).map((row) => row.id);
    return this.repo.publishMany(allowed, auth.userId, now);
  }

  // ===================== 自动判分 =====================

  /** 交卷钩子（ExamAttemptService 调用）：交卷即判客观题，主观题留待阅卷 */
  async gradeOnSubmit(attemptId: string): Promise<void> {
    await this.recomputeAuto(attemptId, new Date());
  }

  /** 补齐任务内从未判过客观题的作答（列表 / 批量发布前调用，判过一次就不再重复） */
  async ensureAutoGraded(taskId: string): Promise<void> {
    const rows = await this.repo.attemptsNeedAutoGrade(taskId);
    if (rows.length === 0) return;
    const now = new Date();
    for (const row of rows) {
      // 单份失败不影响整批（例如并发发布后已锁定）
      await this.recomputeAuto(row.id, now).catch(() => undefined);
    }
  }

  /**
   * 重算单份作答：客观题按标准答案重判（只写自动分），汇总总分与判分状态。
   * 幂等：重复执行结果一致；人工分不覆盖。
   */
  private async recomputeAuto(
    attemptId: string,
    now: Date,
    graderId: string | null = null,
  ): Promise<{
    objectiveScore: number;
    graded: boolean;
    score: number | null;
    passed: boolean | null;
    pendingManualCount: number;
  }> {
    const attempt = await this.repo.findAttempt(attemptId);
    if (!attempt) throw new BizException(ERRORS.EXAM_ATTEMPT_NOT_FOUND, `id=${attemptId}`);
    const questions = await this.repo.questionsOfPaper(attempt.paperId);
    const { writes, aggregate, pendingManualCount } = this.computeAuto(attempt, questions);
    await this.repo.applyAutoGrading(attemptId, writes, aggregate, now, graderId);
    return { ...aggregate, pendingManualCount };
  }

  /** 纯计算：返回需要写回的自动分、汇总与待人工评分题数 */
  private computeAuto(
    attempt: GradingAttemptRow,
    questions: GradingQuestionRow[],
  ): {
    writes: AutoScoreWrite[];
    aggregate: { objectiveScore: number; graded: boolean; score: number | null; passed: boolean | null };
    pendingManualCount: number;
  } {
    const answers = new Map(attempt.answers.map((answer) => [answer.paperQuestionId, answer]));
    const writes: AutoScoreWrite[] = [];
    let objective = 0;
    let total = 0;
    let pendingManual = 0;

    for (const question of questions) {
      const answer = answers.get(question.id);
      const max = Number(question.score);

      if (!isObjective(question.question.type)) {
        if (answer && answer.score !== null) total += Number(answer.score);
        else pendingManual += 1;
        continue;
      }

      // 客观题：人工分不覆盖（正常不会出现，防御处理）
      if (answer && answer.autoGraded === false && answer.score !== null) {
        objective += Number(answer.score);
        continue;
      }

      const got = round2(Math.min(max, this.scoreObjective(question, answer?.answerJson ?? null)));
      objective += got;
      if (answer && (answer.autoGraded === false || Number(answer.score ?? -1) !== got)) {
        writes.push({
          paperQuestionId: question.id,
          questionId: question.questionId,
          answerId: answer.id,
          score: got,
          create: false,
        });
      }
      // 未作答：记 0 分，不建答案行（作答端未作答本就不落库）
    }

    total += objective;
    const graded = pendingManual === 0;
    const score = graded ? round2(total) : null;
    return {
      writes,
      aggregate: {
        objectiveScore: round2(objective),
        graded,
        score,
        passed: graded && score !== null ? score >= Number(attempt.paper.passScore) : null,
      },
      pendingManualCount: pendingManual,
    };
  }

  /** 客观题得分：选项题键集合全等（多选不设部分分）；填空题按命中空数占比给分 */
  private scoreObjective(question: GradingQuestionRow, answerJson: string | null): number {
    const max = Number(question.score);
    if (!answerJson) return 0;
    let body: { keys?: unknown; fills?: unknown };
    try {
      body = JSON.parse(answerJson) as { keys?: unknown; fills?: unknown };
    } catch {
      return 0;
    }

    if (question.question.type === 'FILL_BLANK') {
      const standard = (question.question.fillAnswers ?? '')
        .split('|')
        .map((item) => item.trim().toLowerCase());
      if (standard.length === 0) return 0;
      const fills = Array.isArray(body.fills) ? body.fills : [];
      const hit = standard.filter((cell, index) => {
        const value = fills[index];
        return cell !== '' && typeof value === 'string' && value.trim().toLowerCase() === cell;
      }).length;
      return (hit / standard.length) * max;
    }

    const correct = question.question.options
      .filter((option) => option.isCorrect)
      .map((option) => option.optionKey.trim().toUpperCase())
      .sort();
    if (correct.length === 0) return 0;
    const picked = (Array.isArray(body.keys) ? body.keys : [])
      .map((key) => String(key).trim().toUpperCase())
      .filter((key) => key !== '')
      .sort();
    const same = correct.length === picked.length && correct.every((key, index) => key === picked[index]);
    return same ? max : 0;
  }

  // ===================== 内部：组装与数据范围 =====================

  private buildSummary(rows: GradingListRow[], inProgressCount: number): ExamGradingSummary {
    const scored = rows.filter((row) => row.gradingStatus === 'GRADED' || row.publishedAt !== null);
    const sum = scored.reduce((acc, row) => acc + Number(row.score ?? 0), 0);
    const passed = scored.filter((row) => row.passed === true).length;
    return {
      submittedCount: rows.length,
      pendingCount: rows.filter((row) => row.gradingStatus === 'PENDING').length,
      gradedCount: rows.filter((row) => row.gradingStatus === 'GRADED' && row.publishedAt === null).length,
      publishedCount: rows.filter((row) => row.publishedAt !== null).length,
      avgScore: scored.length === 0 ? 0 : round2(sum / scored.length),
      passRate: scored.length === 0 ? 0 : round2((passed / scored.length) * 100),
      inProgressCount,
    };
  }

  /** 任务存在且落在数据范围内（不存在与不可见一律 4003，避免探测） */
  private async assertTaskVisible(taskId: string, auth: RequestAuth): Promise<TaskRow> {
    const task = await this.repo.findTask(taskId);
    if (!task) throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `id=${taskId}`);
    if (!(await this.repo.taskVisible(taskId, this.taskScopeWhere(auth.scope)))) {
      throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `id=${taskId}`);
    }
    return task;
  }

  /** 列表口径：惰性超时 → 自动判分补齐 → 按人取最新一次 */
  private async loadLatestRows(taskId: string): Promise<GradingListRow[]> {
    await this.attemptRepo.expireOverdue(taskId, new Date());
    await this.ensureAutoGraded(taskId);
    const rows = await this.repo.attemptsOfTask(taskId);
    const latest = new Map<string, GradingListRow>();
    for (const row of rows) {
      const prev = latest.get(row.employee.id);
      if (!prev || row.attemptNo > prev.attemptNo) latest.set(row.employee.id, row);
    }
    return Array.from(latest.values());
  }

  /** 每份作答的待人工评分题数（卷内主观题尚未给分） */
  private pendingManualMap(rows: GradingListRow[], questions: GradingQuestionRow[]): Map<string, number> {
    const subjective = questions.filter((question) => !isObjective(question.question.type));
    const map = new Map<string, number>();
    for (const row of rows) {
      const scored = new Set(
        row.answers.filter((answer) => answer.score !== null).map((answer) => answer.paperQuestionId),
      );
      map.set(row.id, subjective.filter((question) => !scored.has(question.id)).length);
    }
    return map;
  }

  private toListItem(
    row: GradingListRow,
    task: TaskRow,
    questions: GradingQuestionRow[],
    pendingMap: Map<string, number>,
  ): ExamGradingListItem {
    return {
      attemptId: row.id,
      taskId: row.taskId,
      taskCode: task.code,
      taskTitleZh: task.titleZh,
      taskTitleVi: task.titleVi,
      employeeId: row.employee.id,
      employeeNo: row.employee.employeeNo,
      employeeName: row.employee.displayName,
      deptName: row.employee.dept?.nameZh ?? null,
      positionName: row.employee.position?.nameZh ?? null,
      attemptNo: row.attemptNo,
      status: row.status,
      submittedAt: iso(row.submittedAt),
      answeredCount: row.answeredCount,
      questionCount: questions.length,
      objectiveScore: row.objectiveScore === null ? null : Number(row.objectiveScore),
      pendingManualCount: pendingMap.get(row.id) ?? 0,
      gradingStatus: row.gradingStatus as ExamAttemptGradingStatus,
      score: row.score === null ? null : Number(row.score),
      passed: row.passed,
      totalScore: Number(task.paper.totalScore),
      passScore: Number(task.paper.passScore),
      gradedAt: iso(row.gradedAt),
      publishedAt: iso(row.publishedAt),
    };
  }

  private matchStatus(item: ExamGradingListItem, status?: ExamGradingStatusFilter): boolean {
    if (!status) return true;
    if (status === 'PUBLISHED') return item.publishedAt !== null;
    if (status === 'GRADED') return item.publishedAt === null && item.gradingStatus === 'GRADED';
    return item.publishedAt === null && item.gradingStatus === 'PENDING';
  }

  private toQuestionItems(
    attempt: GradingAttemptRow,
    questions: GradingQuestionRow[],
    graderNames: Map<string, string>,
  ): ExamGradingQuestionItem[] {
    const answers = new Map(attempt.answers.map((answer) => [answer.paperQuestionId, answer]));
    return questions.map((question) => {
      const answer = answers.get(question.id);
      const type = question.question.type as ExamQuestionType;
      return {
        paperQuestionId: question.id,
        questionId: question.questionId,
        type,
        sortOrder: question.sortOrder,
        score: Number(question.score),
        contentZh: question.question.contentZh,
        contentVi: question.question.contentVi,
        contentEn: question.question.contentEn,
        options: question.question.options.map((option) => ({
          key: option.optionKey,
          textZh: option.textZh,
          textVi: option.textVi,
          textEn: option.textEn,
          correct: option.isCorrect,
        })),
        answer: this.parseAnswer(answer?.answerJson ?? null),
        answeredAt: iso(answer?.answeredAt ?? null),
        standardAnswer: this.standardAnswerOf(question, type),
        analysisZh: question.question.analysisZh,
        analysisVi: question.question.analysisVi,
        rubric: question.question.rubrics.map((rubric) => ({
          nameZh: rubric.itemZh,
          nameVi: rubric.itemVi,
          maxScore: Number(rubric.maxScore),
          sortOrder: rubric.sortOrder,
        })),
        gotScore: answer && answer.score !== null ? Number(answer.score) : null,
        autoGraded: answer?.autoGraded ?? false,
        comment: answer?.comment ?? null,
        gradedByName: answer?.gradedBy ? (graderNames.get(answer.gradedBy) ?? null) : null,
        gradedAt: iso(answer?.gradedAt ?? null),
      };
    });
  }

  private parseAnswer(answerJson: string | null): { keys?: string[]; fills?: string[]; text?: string } | null {
    if (!answerJson) return null;
    try {
      const body = JSON.parse(answerJson) as { keys?: unknown; fills?: unknown; text?: unknown };
      const result: { keys?: string[]; fills?: string[]; text?: string } = {};
      if (Array.isArray(body.keys)) result.keys = body.keys.map((key) => String(key));
      if (Array.isArray(body.fills)) result.fills = body.fills.map((fill) => String(fill));
      if (typeof body.text === 'string') result.text = body.text;
      return Object.keys(result).length === 0 ? null : result;
    } catch {
      return null;
    }
  }

  private standardAnswerOf(
    question: GradingQuestionRow,
    type: ExamQuestionType,
  ): { keys?: string[]; fills?: string[]; text?: string | null } {
    if (type === 'FILL_BLANK') {
      return { fills: (question.question.fillAnswers ?? '').split('|') };
    }
    if (type === 'SHORT_ANSWER' || type === 'PRACTICAL') {
      return { text: question.question.answerZh ?? null };
    }
    return {
      keys: question.question.options.filter((option) => option.isCorrect).map((option) => option.optionKey),
    };
  }

  /** 任务可见范围（与 M3-04 / M3-05 一致：目标部门 / 参与人部门 / 本人） */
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
}