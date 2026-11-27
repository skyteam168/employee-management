import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ERRORS } from '@em/shared';
import type {
  ExamAnswerQuestionItem,
  ExamAnswerSaveResult,
  ExamAttemptEventReportResult,
  ExamAttemptEventsResult,
  ExamAttemptHeartbeatResult,
  ExamAttemptProgressItem,
  ExamAttemptProgressResult,
  ExamAttemptProgressSummary,
  ExamAttemptSession,
  ExamAttemptStatus,
  ExamAttemptSubmitResult,
  ExamMyExamItem,
  ExamMyExamState,
  EmployeeExamItem,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth, ResolvedScope } from '../../core/context/auth-context';
import type {
  ExamAttemptProgressQueryDto,
  ReportAttemptEventsDto,
  SaveAnswerItemDto,
  StartExamAttemptDto,
  SubmitExamAttemptDto,
} from './dto/exam-attempt.dto';
import { buildAttemptOrders, orderOptionsByKeys } from './exam-shuffle';
import { examTaskScopeWhere } from '../exam-shared/exam-scope.util';
import {
  ExamAttemptRepository,
  type AnswerWriteData,
  type AttemptRow,
  type PaperQuestionRow,
} from './exam-attempt.repository';
import { ExamTaskRepository } from './exam-task.repository';
import { ExamGradingService } from './exam-grading.service';
import { ExamGradingWorker } from './exam-grading.worker';

const DEFAULT_PAGE_SIZE = 20;
/** 心跳间隔超过 90s 视为断线一次（M3-07 防作弊取用） */
const HEARTBEAT_GAP_MS = 90_000;
/** 客户端时间容差：作答时间超前服务器 5 分钟以上按服务器时间落库 */
const FUTURE_SKEW_MS = 5 * 60_000;
const MAX_SHORT_ANSWER_LEN = 5000;
/** 分析题作答上限（M3-10）：需要写论述，放宽到 10000 字 */
const MAX_ANALYSIS_LEN = 10_000;
const MAX_FILL_LEN = 500;

const iso = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);

/** 剩余秒数：向上取整，过期后恒为 0 */
function remainingSecondsOf(deadlineAt: Date, now: Date): number {
  return Math.max(0, Math.ceil((deadlineAt.getTime() - now.getTime()) / 1000));
}

/** 填空题空数：题库以 `|` 分隔标准答案，空数与题面一致 */
function fillCountOf(fillAnswers: string | null): number | null {
  if (!fillAnswers) return null;
  const parts = fillAnswers.split('|');
  return parts.length > 0 ? parts.length : null;
}

/**
 * 答案形状校验（按题型）：不合法抛 4038，合法返回规范化后的 JSON 文本。
 * 规范化能去掉重复键、首尾空格，M3-06 判分不必再兜底。
 */
function normalizeAnswer(
  type: PaperQuestionRow['question']['type'],
  raw: string,
  optionKeys: string[],
  fillCount: number | null,
): string {
  const invalid = (reason: string): never => {
    throw new BizException(ERRORS.EXAM_ATTEMPT_ANSWER_INVALID, reason);
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return invalid('answerJson 不是合法 JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return invalid('answerJson 必须是对象');
  }
  const body = parsed as Record<string, unknown>;

  const readKeys = (): string[] => {
    const keys = body.keys;
    if (!Array.isArray(keys) || keys.length === 0) return invalid('keys 必须是非空数组');
    const allowed = new Set(optionKeys.map((key) => key.toUpperCase()));
    const result: string[] = [];
    for (const key of keys) {
      if (typeof key !== 'string') return invalid('选项键必须是字符串');
      const normalized = key.trim().toUpperCase();
      if (!allowed.has(normalized)) return invalid(`选项键 ${normalized} 不属于本题`);
      if (!result.includes(normalized)) result.push(normalized);
    }
    return result;
  };

  switch (type) {
    case 'SINGLE_CHOICE':
    case 'TRUE_FALSE': {
      const keys = readKeys();
      if (keys.length !== 1) return invalid('单选题/判断题只能有 1 个选项');
      return JSON.stringify({ keys });
    }
    case 'MULTIPLE_CHOICE': {
      const keys = readKeys();
      return JSON.stringify({ keys });
    }
    case 'FILL_BLANK': {
      const fills = body.fills;
      if (!Array.isArray(fills) || fills.length === 0) return invalid('fills 必须是非空数组');
      if (fillCount !== null && fills.length !== fillCount) {
        return invalid(`本题共 ${fillCount} 空，实际提交 ${fills.length} 个`);
      }
      const values: string[] = [];
      for (const item of fills) {
        if (typeof item !== 'string') return invalid('填空答案必须是字符串');
        const text = item.trim();
        if (text.length > MAX_FILL_LEN) return invalid(`单个填空答案不能超过 ${MAX_FILL_LEN} 字`);
        values.push(text);
      }
      return JSON.stringify({ fills: values });
    }
    case 'SHORT_ANSWER':
    case 'ANALYSIS': {
      const text = body.text;
      if (typeof text !== 'string') return invalid('text 必须是字符串');
      const limit = type === 'ANALYSIS' ? MAX_ANALYSIS_LEN : MAX_SHORT_ANSWER_LEN;
      if (text.length > limit) {
        return invalid(`${type === 'ANALYSIS' ? '分析题' : '简答题'}答案不能超过 ${limit} 字`);
      }
      return JSON.stringify({ text });
    }
    default:
      // PRACTICAL：由考官现场评分，不产生答案行
      return invalid('实操题不需要提交答案');
  }
}

/**
 * 作答端（M3-05）。
 * 口径：
 * 1) 身份一律取 `principal.employeeId`，请求体里的任何员工标识都不认；未绑定员工档案 → 4039；
 * 2) 开考须任务 PUBLISHED 且落在时间窗内、本人在参与人快照内、次数未用尽；已有进行中记录幂等返回；
 * 3) `deadlineAt = min(开考时间 + 试卷时长, 任务 endAt)`，开考即写死；超时惰性置 EXPIRED（submittedAt = deadlineAt），已存答案保留参与判分；
 * 4) 答案保存只在 IN_PROGRESS 且未超时时受理，逐题 upsert，answeredAt 旧的补传不覆盖新答案；
 * 5) 交卷后 M3-05 不回分数（scoreVisible 恒为 false），M3-06 回填 score/passed。
 */
@Injectable()
export class ExamAttemptService {
  private readonly logger = new Logger(ExamAttemptService.name);

  constructor(
    private readonly repo: ExamAttemptRepository,
    private readonly taskRepo: ExamTaskRepository,
    private readonly grading: ExamGradingService,
    private readonly gradingWorker: ExamGradingWorker,
  ) {}

  // ===================== 答题端 =====================

  /** 我的考试：本人参与的进行中/待开始/已交卷/已超时/已结束任务 */
  async mine(auth: RequestAuth): Promise<ExamMyExamItem[]> {
    const employeeId = this.requireEmployee(auth);
    const now = new Date();
    await this.repo.expireOverdueOfEmployee(employeeId, now);

    const rows = await this.repo.myExams(employeeId);
    const attempts = await this.repo.myAttempts(
      employeeId,
      rows.map((row) => row.taskId),
    );

    const latest = new Map<string, (typeof attempts)[number]>();
    for (const attempt of attempts) {
      const prev = latest.get(attempt.taskId);
      if (!prev || attempt.attemptNo > prev.attemptNo) latest.set(attempt.taskId, attempt);
    }

    return rows.map((row) => {
      const attempt = latest.get(row.taskId) ?? null;
      const taskOpen = row.task.status === 'PUBLISHED' && now >= row.task.startAt && now <= row.task.endAt;
      let state: ExamMyExamState;
      if (attempt?.status === 'IN_PROGRESS') state = 'ONGOING';
      else if (attempt?.status === 'SUBMITTED') state = 'SUBMITTED';
      else if (attempt?.status === 'EXPIRED') state = 'EXPIRED';
      else if (taskOpen) state = 'NOT_STARTED';
      else state = 'ENDED';

      return {
        taskId: row.taskId,
        taskCode: row.task.code,
        titleZh: row.task.titleZh,
        titleVi: row.task.titleVi,
        titleEn: row.task.titleEn,
        paperId: row.task.paper.id,
        paperTitleZh: row.task.paper.titleZh,
        paperTitleVi: row.task.paper.titleVi,
        startAt: row.task.startAt.toISOString(),
        endAt: row.task.endAt.toISOString(),
        durationMinutes: row.task.paper.durationMinutes,
        totalScore: Number(row.task.paper.totalScore),
        passScore: Number(row.task.paper.passScore),
        maxAttempts: row.task.maxAttempts,
        attemptCount: row.attemptCount,
        state,
        attemptId: attempt?.id ?? null,
        attemptStatus: attempt?.status ?? null,
        remainingSeconds:
          attempt?.status === 'IN_PROGRESS' ? remainingSecondsOf(attempt.deadlineAt, now) : 0,
        deadlineAt: iso(attempt?.deadlineAt ?? null),
        gradingStatus: attempt?.gradingStatus ?? null,
        // 成绩仅发布后下发，避免员工提前看到分数
        score: attempt?.publishedAt ? Number(attempt.score ?? 0) : null,
        passed: attempt?.publishedAt ? (attempt.passed ?? null) : null,
        gradeVisible: Boolean(attempt?.publishedAt),
        publishedAt: iso(attempt?.publishedAt ?? null),
      };
    });
  }

  /** 开考（幂等：已有进行中记录直接返回该次现场） */
  async open(dto: StartExamAttemptDto, auth: RequestAuth): Promise<ExamAttemptSession> {
    const employeeId = this.requireEmployee(auth);
    const now = new Date();

    const task = await this.repo.findTask(dto.taskId);
    if (!task) throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `id=${dto.taskId}`);
    if (task.status !== 'PUBLISHED' || now < task.startAt || now > task.endAt) {
      throw new BizException(ERRORS.EXAM_ATTEMPT_TASK_NOT_OPEN, `task=${task.code}`);
    }

    const participant = await this.repo.findParticipant(task.id, employeeId);
    if (!participant) throw new BizException(ERRORS.EXAM_ATTEMPT_NOT_PARTICIPANT, `task=${task.code}`);

    // 先惰性过期本人在该任务的旧作答，避免「已超时仍算进行中」占住次数
    await this.repo.expireOverdue(task.id, now);
    const active = await this.repo.findActive(task.id, employeeId);
    if (active) return this.buildSession(active, now);

    const used = (await this.repo.findParticipant(task.id, employeeId))?.attemptCount ?? participant.attemptCount;
    if (used >= task.maxAttempts) {
      throw new BizException(ERRORS.EXAM_ATTEMPT_LIMIT_REACHED, `used=${used}/${task.maxAttempts}`);
    }

    const deadlineAt = new Date(
      Math.min(now.getTime() + task.paper.durationMinutes * 60_000, task.endAt.getTime()),
    );
    const deviceInfo = (dto.deviceInfo ?? auth.userAgent ?? '').slice(0, 200) || null;

    // M3-07：开考时一次生成题序 / 选项序快照（种子 = 任务|人|次数），续答 / 刷新 / 换端都按同一顺序
    const paperRows = await this.repo.questions(task.paperId);
    const orders = buildAttemptOrders(
      paperRows,
      `${task.id}|${employeeId}|${used + 1}`,
      task.shuffleQuestions,
      task.shuffleOptions,
    );

    try {
      const created = await this.repo.createAttempt({
        taskId: task.id,
        paperId: task.paperId,
        employeeId,
        attemptNo: used + 1,
        startedAt: now,
        deadlineAt,
        deviceInfo,
        orders,
      });
      return this.buildSession(created, now);
    } catch (error) {
      // 连点并发：唯一索引 (taskId, employeeId, attemptNo) 冲突后回读，按幂等返回
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const again =
          (await this.repo.findActive(task.id, employeeId)) ??
          (await this.repo.findByTaskEmployee(task.id, employeeId, used + 1));
        if (again) return this.buildSession(again, now);
      }
      throw error;
    }
  }

  /** 续答：题目快照 + 已存答案 + 剩余秒数（超时先惰性置 EXPIRED） */
  async session(id: string, auth: RequestAuth): Promise<ExamAttemptSession> {
    const attempt = await this.assertOwned(id, auth);
    const fresh = await this.refreshExpiry(attempt, new Date());
    return this.buildSession(fresh, new Date());
  }

  /** 保存答案（逐题 upsert，旧的补传不覆盖新答案） */
  async save(id: string, dto: { items: SaveAnswerItemDto[] }, auth: RequestAuth): Promise<ExamAnswerSaveResult> {
    const attempt = await this.assertOwned(id, auth);
    const now = new Date();
    const fresh = await this.refreshExpiry(attempt, now);
    if (fresh.status !== 'IN_PROGRESS') {
      throw new BizException(ERRORS.EXAM_ATTEMPT_STATUS_INVALID, `status=${fresh.status}`);
    }

    const writes = await this.toWrites(fresh, dto.items, now);
    const { savedCount, answeredCount } = await this.repo.saveAnswers(fresh.id, writes, now);
    return {
      serverNow: now.toISOString(),
      savedAt: now.toISOString(),
      savedCount,
      skippedCount: dto.items.length - savedCount,
      answeredCount,
      remainingSeconds: remainingSecondsOf(fresh.deadlineAt, now),
    };
  }

  /** 交卷：先落库最后一批答案再置 SUBMITTED；已交卷幂等；超时仍受理一次以封存答案 */
  async submit(id: string, dto: SubmitExamAttemptDto, auth: RequestAuth): Promise<ExamAttemptSubmitResult> {
    const attempt = await this.assertOwned(id, auth);
    const now = new Date();

    // 超时不阻塞交卷（封存已存答案）：直接按现状落库，不在这里置 EXPIRED
    if (attempt.status === 'IN_PROGRESS' && dto.items?.length) {
      const writes = await this.toWrites(attempt, dto.items, now);
      await this.repo.saveAnswers(attempt.id, writes, now);
    }
    if (attempt.status === 'EXPIRED' && dto.items?.length) {
      const writes = await this.toWrites(attempt, dto.items, now);
      await this.repo.saveAnswers(attempt.id, writes, now);
    }

    if (attempt.status === 'IN_PROGRESS') {
      await this.repo.markSubmitted(attempt.id, now);
    }

    // 交卷即自动判客观题（M3-06）；主观题留待阅卷。
    // M6-14（修压测 P0）：判分改为后台异步 —— 交卷只落库并入队，P95 不再被判分耗时拉高；
    // 队列 + 30s 兜底扫描保证不丢，管理员端查看成绩/批量发布时另有 ensureAutoGraded 补齐。
    let gradingFailed = false;
    try {
      this.gradingWorker.enqueue(attempt.id);
    } catch (error) {
      gradingFailed = true;
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`交卷判分入队失败 attemptId=${attempt.id}：${reason}`);
    }

    const current = (await this.repo.findOwned(attempt.id, attempt.employeeId)) ?? attempt;
    const questionCount = (await this.repo.questions(current.paperId)).length;
    return {
      attemptId: current.id,
      status: current.status,
      submittedAt: iso(current.submittedAt) ?? now.toISOString(),
      answeredCount: current.answeredCount,
      questionCount,
      scoreVisible: false,
      gradingFailed,
    };
  }

  /** 心跳：返回服务器时间与剩余秒数，断线超过 90s 累加 interruptedCount */
  async heartbeat(id: string, auth: RequestAuth): Promise<ExamAttemptHeartbeatResult> {
    const attempt = await this.assertOwned(id, auth);
    const now = new Date();
    const fresh = await this.refreshExpiry(attempt, now);

    const lastActive = fresh.lastSavedAt ?? fresh.startedAt;
    const interrupted = now.getTime() - lastActive.getTime() > HEARTBEAT_GAP_MS;
    const row = await this.repo.heartbeat(fresh.id, now, interrupted);

    return {
      serverNow: now.toISOString(),
      remainingSeconds: remainingSecondsOf(fresh.deadlineAt, now),
      status: fresh.status,
      answeredCount: fresh.answeredCount,
      switchCount: fresh.switchCount,
      interruptedCount: row?.interruptedCount ?? fresh.interruptedCount,
    };
  }

  /**
   * 切屏上报（M3-07）：本人 + 进行中；客户端只给类型与离开时长，落库时间由服务端决定。
   * 只记录不阻断（口径：处置权在阅卷人，不做自动交卷）。
   */
  async reportEvents(
    id: string,
    dto: ReportAttemptEventsDto,
    auth: RequestAuth,
  ): Promise<ExamAttemptEventReportResult> {
    const attempt = await this.assertOwned(id, auth);
    const now = new Date();
    const fresh = await this.refreshExpiry(attempt, now);
    if (fresh.status !== 'IN_PROGRESS') {
      throw new BizException(ERRORS.EXAM_ATTEMPT_STATUS_INVALID, `status=${fresh.status}`);
    }

    const items = dto.items.map((item) => ({
      kind: item.kind,
      durationSeconds: item.durationSeconds ?? null,
    }));
    const userAgent = (auth.userAgent ?? '').slice(0, 200) || null;
    const switchCount = await this.repo.appendEvents(fresh.id, items, now, userAgent);

    return { acceptedCount: items.length, switchCount, serverNow: now.toISOString() };
  }

  /** 切屏记录（管理端阅卷台）：明细 + 汇总；数据范围沿用任务可见范围 */
  async events(id: string, auth: RequestAuth): Promise<ExamAttemptEventsResult> {
    const detail = await this.repo.eventDetail(id, 200);
    if (!detail.attempt) throw new BizException(ERRORS.EXAM_ATTEMPT_FORBIDDEN, `id=${id}`);
    const visible = await this.taskRepo.existsVisible(
      detail.attempt.taskId,
      examTaskScopeWhere(auth.scope) ?? {},
    );
    if (!visible) throw new BizException(ERRORS.EXAM_ATTEMPT_FORBIDDEN, `id=${id}`);

    return {
      attemptId: detail.attempt.id,
      switchCount: detail.attempt.switchCount,
      lastSwitchAt: iso(detail.attempt.lastSwitchAt),
      totalCount: detail.total,
      maxDurationSeconds: detail.items.reduce(
        (max, item) => Math.max(max, item.durationSeconds ?? 0),
        0,
      ),
      items: detail.items.map((item) => ({
        id: item.id,
        kind: item.kind,
        occurredAt: item.occurredAt.toISOString(),
        durationSeconds: item.durationSeconds,
        userAgent: item.userAgent,
      })),
    };
  }

  // ===================== 员工 360（M1-09）=====================

  /**
   * 员工 360 考试块：某员工已发布成绩（最多 take 条）+ 全量条数 + 未发布条数。
   * - 只取 `publishedAt` 非空：与员工端「我的考试」同口径，360 不绕过成绩发布控制点；
   * - 不做权限判断：功能权限码由 `Employee360Service` 统一判定；
   * - 不叠加考试任务可见范围（已确认口径）：员工档案可见即其已发布成绩可见，
   *   否则同一员工在阅卷台与 360 里的条数会不一致。
   */
  async publishedResultsOf(
    employeeId: string,
    take = 5,
  ): Promise<{ total: number; pendingCount: number; items: EmployeeExamItem[] }> {
    const [rows, total, pendingCount] = await Promise.all([
      this.repo.publishedByEmployee(employeeId, take),
      this.repo.countPublishedByEmployee(employeeId),
      this.repo.countUnpublishedByEmployee(employeeId),
    ]);
    return {
      total,
      pendingCount,
      items: rows.map((row) => ({
        id: row.id,
        taskId: row.taskId,
        taskCode: row.task.code,
        taskTitleZh: row.task.titleZh,
        taskTitleVi: row.task.titleVi,
        taskTitleEn: row.task.titleEn,
        paperCode: row.paper.code,
        paperName: row.paper.titleZh,
        paperNameZh: row.paper.titleZh,
        paperNameVi: row.paper.titleVi,
        paperNameEn: row.paper.titleEn,
        attemptNo: row.attemptNo,
        examAt: iso(row.submittedAt)?.slice(0, 10) ?? null,
        score: row.score === null ? null : Number(row.score),
        maxScore: Number(row.paper.totalScore),
        passScore: Number(row.paper.passScore),
        passed: row.passed ?? null,
        gradingStatus: row.gradingStatus,
        publishedAt: iso(row.publishedAt),
      })),
    };
  }

  // ===================== 管理端 =====================

  /** 作答进度：指标卡 + 分页（数据范围沿用任务可见范围；统计按人取最新一次作答） */
  async progress(query: ExamAttemptProgressQueryDto, auth: RequestAuth): Promise<ExamAttemptProgressResult> {
    const now = new Date();
    const scopeWhere = examTaskScopeWhere(auth.scope);
    const visible = await this.taskRepo.existsVisible(query.taskId, scopeWhere ?? {});
    if (!visible) throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `id=${query.taskId}`);

    await this.repo.expireOverdue(query.taskId, now);

    const { participants, attempts } = await this.repo.progressSource(
      query.taskId,
      this.participantScopeWhere(auth.scope),
    );

    const latest = new Map<string, (typeof attempts)[number]>();
    for (const attempt of attempts) {
      const prev = latest.get(attempt.employeeId);
      if (!prev || attempt.attemptNo > prev.attemptNo) latest.set(attempt.employeeId, attempt);
    }

    const all: ExamAttemptProgressItem[] = participants.map((participant) => {
      const attempt = latest.get(participant.employeeId) ?? null;
      return {
        employeeId: participant.employeeId,
        employeeNo: participant.employee.employeeNo,
        displayName: participant.employee.displayName,
        deptName: participant.employee.dept?.nameZh ?? null,
        positionName: participant.employee.positionName ?? null,
        attemptId: attempt?.id ?? null,
        attemptNo: attempt?.attemptNo ?? 0,
        status: attempt?.status ?? 'NOT_STARTED',
        startedAt: iso(attempt?.startedAt ?? null),
        submittedAt: iso(attempt?.submittedAt ?? null),
        answeredCount: attempt?.answeredCount ?? 0,
        switchCount: attempt?.switchCount ?? 0,
        score: attempt?.score === null || attempt?.score === undefined ? null : Number(attempt.score),
        passed: attempt?.passed ?? null,
        remainingSeconds: attempt?.status === 'IN_PROGRESS' ? remainingSecondsOf(attempt.deadlineAt, now) : 0,
        accountMissing: !participant.employee.user || participant.employee.user.status !== 1,
      };
    });

    const summary: ExamAttemptProgressSummary = {
      total: all.length,
      notStarted: all.filter((item) => item.status === 'NOT_STARTED').length,
      inProgress: all.filter((item) => item.status === 'IN_PROGRESS').length,
      submitted: all.filter((item) => item.status === 'SUBMITTED').length,
      expired: all.filter((item) => item.status === 'EXPIRED').length,
    };

    const keyword = query.keyword?.toLowerCase();
    const filtered = all.filter((item) => {
      if (query.status && item.status !== query.status) return false;
      if (!keyword) return true;
      return (
        item.employeeNo.toLowerCase().includes(keyword) || item.displayName.toLowerCase().includes(keyword)
      );
    });

    const page = query.page && query.page > 0 ? query.page : 1;
    const pageSize = query.pageSize && query.pageSize > 0 ? query.pageSize : DEFAULT_PAGE_SIZE;
    const start = (page - 1) * pageSize;

    return {
      summary,
      items: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
    };
  }

  // ===================== 内部：身份、归属、计时 =====================

  private requireEmployee(auth: RequestAuth): string {
    if (!auth.employeeId) throw new BizException(ERRORS.EXAM_ATTEMPT_NO_EMPLOYEE, `user=${auth.userId}`);
    return auth.employeeId;
  }

  /** 归属校验：不存在 4007、他人的记录 4037（不把他人记录内容带出） */
  private async assertOwned(id: string, auth: RequestAuth): Promise<AttemptRow> {
    const employeeId = this.requireEmployee(auth);
    const owned = await this.repo.findOwned(id, employeeId);
    if (owned) return owned;
    const existing = await this.repo.findAnyById(id);
    if (existing) throw new BizException(ERRORS.EXAM_ATTEMPT_FORBIDDEN, `id=${id}`);
    throw new BizException(ERRORS.EXAM_ATTEMPT_NOT_FOUND, `id=${id}`);
  }

  /** 惰性超时：已过 deadline 仍 IN_PROGRESS → EXPIRED（submittedAt = deadlineAt） */
  private async refreshExpiry(attempt: AttemptRow, now: Date): Promise<AttemptRow> {
    if (attempt.status !== 'IN_PROGRESS' || attempt.deadlineAt.getTime() >= now.getTime()) return attempt;
    await this.repo.expireOne(attempt.id, attempt.deadlineAt, now);
    return (await this.repo.findOwned(attempt.id, attempt.employeeId)) ?? attempt;
  }

  /** 答案落库数据：题位归属本卷 + 形状校验 + 客户端时间容差 */
  private async toWrites(
    attempt: AttemptRow,
    items: SaveAnswerItemDto[],
    now: Date,
  ): Promise<AnswerWriteData[]> {
    const questions = await this.repo.questions(attempt.paperId);
    const byId = new Map(questions.map((row) => [row.id, row]));

    return items.map((item) => {
      const row = byId.get(item.paperQuestionId);
      if (!row) {
        throw new BizException(ERRORS.EXAM_ATTEMPT_ANSWER_INVALID, `题位 ${item.paperQuestionId} 不属于本卷`);
      }
      const answerJson = normalizeAnswer(
        row.question.type,
        item.answerJson,
        row.question.options.map((option) => option.optionKey),
        fillCountOf(row.question.fillAnswers),
      );
      const answeredAt = new Date(item.answeredAt);
      if (Number.isNaN(answeredAt.getTime())) {
        throw new BizException(ERRORS.EXAM_ATTEMPT_ANSWER_INVALID, '作答时间不合法');
      }
      return {
        paperQuestionId: row.id,
        questionId: row.questionId,
        answerJson,
        answeredAt: answeredAt.getTime() > now.getTime() + FUTURE_SKEW_MS ? now : answeredAt,
      };
    });
  }

  /** 作答现场：题目白名单快照 + 已存答案（不含任何答案/解析字段） */
  private async buildSession(attempt: AttemptRow, now: Date): Promise<ExamAttemptSession> {
    const [rows, answers, orderRows] = await Promise.all([
      this.repo.questions(attempt.paperId),
      this.repo.answers(attempt.id),
      this.repo.questionOrders(attempt.id),
    ]);

    // M3-07：按开考快照的题序与选项序输出；快照缺失的历史作答回退原序
    const orderMap = new Map(orderRows.map((order) => [order.paperQuestionId, order]));
    const orderedRows =
      orderRows.length > 0
        ? [...rows].sort(
            (left, right) =>
              (orderMap.get(left.id)?.sortOrder ?? Number.MAX_SAFE_INTEGER) -
                (orderMap.get(right.id)?.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
              left.sortOrder - right.sortOrder,
          )
        : rows;

    const questions: ExamAnswerQuestionItem[] = orderedRows.map((row, rowIndex) => ({
      paperQuestionId: row.id,
      questionId: row.questionId,
      type: row.question.type,
      score: Number(row.score),
      sortOrder: rowIndex + 1,
      stemZh: row.question.contentZh,
      stemVi: row.question.contentVi,
      stemEn: row.question.contentEn,
      imageKey: row.question.imageKey,
      options: orderOptionsByKeys(
        row.question.options,
        orderMap.get(row.id)?.optionOrderJson,
      ).map((option, optionIndex) => ({
        key: option.optionKey,
        textZh: option.textZh,
        textVi: option.textVi,
        textEn: option.textEn,
        imageKey: option.imageKey,
        sortOrder: optionIndex + 1,
      })),
      fillCount: fillCountOf(row.question.fillAnswers),
      practicalNotice: row.question.type === 'PRACTICAL',
    }));

    // 设计 §九.3：交卷 / 超时后不再下发题目与答案，只留计数与状态，避免交卷后回看取题
    const sealed = attempt.status !== 'IN_PROGRESS';

    return {
      attemptId: attempt.id,
      taskId: attempt.taskId,
      taskCode: attempt.task.code,
      titleZh: attempt.task.titleZh,
      titleVi: attempt.task.titleVi,
      paperId: attempt.paperId,
      paperTitleZh: attempt.paper.titleZh,
      paperTitleVi: attempt.paper.titleVi,
      attemptNo: attempt.attemptNo,
      status: attempt.status as ExamAttemptStatus,
      startedAt: attempt.startedAt.toISOString(),
      deadlineAt: attempt.deadlineAt.toISOString(),
      serverNow: now.toISOString(),
      remainingSeconds: remainingSecondsOf(attempt.deadlineAt, now),
      totalScore: Number(attempt.paper.totalScore),
      passScore: Number(attempt.paper.passScore),
      questionCount: questions.length,
      answeredCount: answers.length,
      switchCount: attempt.switchCount,
      questions: sealed ? [] : questions,
      answers: sealed
        ? []
        : answers.map((answer) => ({
            paperQuestionId: answer.paperQuestionId,
            answerJson: answer.answerJson,
            answeredAt: answer.answeredAt.toISOString(),
          })),
    };
  }

  // ===================== 内部：数据范围 =====================

  /** 进度名单范围：只看可见部门的参与人 + 本人 */
  private participantScopeWhere(scope: ResolvedScope): Prisma.ExamTaskParticipantWhereInput | null {
    if (scope.all) return null;
    const or: Prisma.ExamTaskParticipantWhereInput[] = [];
    if (scope.deptIds.length > 0) or.push({ employee: { is: { deptId: { in: scope.deptIds } } } });
    if (scope.selfEmployeeId) or.push({ employeeId: scope.selfEmployeeId });
    if (or.length === 0) return { id: { in: [] } };
    return { OR: or };
  }
}