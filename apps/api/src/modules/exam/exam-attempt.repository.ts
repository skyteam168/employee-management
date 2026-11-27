import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ExamAttemptEventKind } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OutboxEnqueuer } from '../../core/outbox/outbox-enqueuer.service';

/**
 * 答题端题目投影：只取作答需要的字段。
 * 注意：`question.fillAnswers` 仅用于服务端算「空数」（fillCount），**不得原样下发**；
 * `isCorrect` / `answerZh|Vi` / `analysis*` 一律不 select，从查询层杜绝泄题。
 */
export const answerQuestionSelect = {
  id: true,
  questionId: true,
  score: true,
  sortOrder: true,
  question: {
    select: {
      type: true,
      contentZh: true,
      contentVi: true,
      contentEn: true,
      imageKey: true,
      fillAnswers: true,
      options: {
        select: {
          optionKey: true,
          textZh: true,
          textVi: true,
          textEn: true,
          imageKey: true,
          sortOrder: true,
        },
        orderBy: { sortOrder: 'asc' },
      },
    },
  },
} satisfies Prisma.ExamPaperQuestionSelect;

export type PaperQuestionRow = Prisma.ExamPaperQuestionGetPayload<{ select: typeof answerQuestionSelect }>;

/**
 * M6-14（修压测 P0）：交互式事务在连接池饱和时的等待/超时。
 * Prisma maxWait 默认仅 2s，交卷集中时直接抛「Transaction API error」，原先被 .catch 静默吞掉。
 */
const TX_OPTIONS = { maxWait: 15_000, timeout: 30_000 } as const;

/** 开考时落库的顺序快照入参（M3-07） */
export interface AttemptOrderInput {
  paperQuestionId: string;
  /** 本次作答中的位置（1 起） */
  sortOrder: number;
  /** 选项展示顺序（optionKey 数组 JSON）；无选项题型为 null */
  optionOrderJson: string | null;
}

/** 作答记录关联：任务时间窗/次数 + 试卷时长/分值 */
export const attemptInclude = {
  task: {
    select: {
      id: true,
      code: true,
      titleZh: true,
      titleVi: true,
      titleEn: true,
      startAt: true,
      endAt: true,
      maxAttempts: true,
      status: true,
    },
  },
  paper: {
    select: {
      id: true,
      titleZh: true,
      titleVi: true,
      titleEn: true,
      durationMinutes: true,
      totalScore: true,
      passScore: true,
    },
  },
} satisfies Prisma.ExamAttemptInclude;

export type AttemptRow = Prisma.ExamAttemptGetPayload<{ include: typeof attemptInclude }>;

/** 「我的考试」参与人行：参与人快照 + 任务 + 试卷 */
export const myExamSelect = {
  taskId: true,
  employeeId: true,
  attemptCount: true,
  task: {
    select: {
      id: true,
      code: true,
      titleZh: true,
      titleVi: true,
      titleEn: true,
      startAt: true,
      endAt: true,
      maxAttempts: true,
      status: true,
      paper: {
        select: {
          id: true,
          titleZh: true,
          titleVi: true,
          titleEn: true,
          totalScore: true,
          passScore: true,
          durationMinutes: true,
        },
      },
    },
  },
} satisfies Prisma.ExamTaskParticipantSelect;

export type MyExamRow = Prisma.ExamTaskParticipantGetPayload<{ select: typeof myExamSelect }>;

export interface AnswerWriteData {
  paperQuestionId: string;
  questionId: string;
  answerJson: string;
  answeredAt: Date;
}

/**
 * 作答端数据访问（M3-05）。
 * 并发要点：开考在事务内「查进行中 → 创建 attempt → 参与人次数 +1」，并由
 * `(taskId, employeeId, attemptNo)` 唯一索引兜底连点；答案保存按题 upsert，
 * 只有 answeredAt 更新才覆盖（乱序补传不冲掉新答案）。
 */
@Injectable()
export class ExamAttemptRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxEnqueuer,
  ) {}

  /** 开考用任务（含试卷时长）：软删返回 null */
  findTask(taskId: string) {
    return this.prisma.examTask.findFirst({
      where: { id: taskId, deletedAt: null },
      select: {
        id: true,
        code: true,
        status: true,
        startAt: true,
        endAt: true,
        maxAttempts: true,
        paperId: true,
        /** M3-07 防作弊开关 */
        shuffleQuestions: true,
        shuffleOptions: true,
        paper: { select: { id: true, durationMinutes: true, status: true, totalScore: true } },
      },
    });
  }

  findParticipant(taskId: string, employeeId: string) {
    return this.prisma.examTaskParticipant.findUnique({
      where: { taskId_employeeId: { taskId, employeeId } },
      select: { id: true, attemptCount: true },
    });
  }

  /** 本人该任务下进行中的作答（最多一条，唯一索引保证） */
  findActive(taskId: string, employeeId: string): Promise<AttemptRow | null> {
    return this.prisma.examAttempt.findFirst({
      where: { taskId, employeeId, status: 'IN_PROGRESS' },
      include: attemptInclude,
      orderBy: { attemptNo: 'desc' },
    });
  }

  /** 按 id + 本人过滤（越权一律当作不存在，不泄露他人记录） */
  findOwned(id: string, employeeId: string): Promise<AttemptRow | null> {
    return this.prisma.examAttempt.findFirst({
      where: { id, employeeId },
      include: attemptInclude,
    });
  }

  /** 仅判存在（用于区分「记录不存在」4007 与「他人的作答记录」4037） */
  findAnyById(id: string): Promise<{ id: string; employeeId: string } | null> {
    return this.prisma.examAttempt.findUnique({ where: { id }, select: { id: true, employeeId: true } });
  }

  findByTaskEmployee(taskId: string, employeeId: string, attemptNo: number): Promise<AttemptRow | null> {
    return this.prisma.examAttempt.findUnique({
      where: { taskId_employeeId_attemptNo: { taskId, employeeId, attemptNo } },
      include: attemptInclude,
    });
  }

  /** 开考事务：创建 attempt、落题目/选项顺序快照（M3-07）并累加参与人已用次数 */
  async createAttempt(data: {
    taskId: string;
    paperId: string;
    employeeId: string;
    attemptNo: number;
    startedAt: Date;
    deadlineAt: Date;
    deviceInfo: string | null;
    /** M3-07：开考时按任务开关生成的顺序快照 */
    orders: AttemptOrderInput[];
  }): Promise<AttemptRow> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.examAttempt.create({
        data: {
          taskId: data.taskId,
          paperId: data.paperId,
          employeeId: data.employeeId,
          attemptNo: data.attemptNo,
          status: 'IN_PROGRESS',
          startedAt: data.startedAt,
          deadlineAt: data.deadlineAt,
          deviceInfo: data.deviceInfo,
        },
        include: attemptInclude,
      });
      if (data.orders.length > 0) {
        await tx.examAttemptQuestion.createMany({
          data: data.orders.map((order) => ({
            attemptId: created.id,
            paperQuestionId: order.paperQuestionId,
            sortOrder: order.sortOrder,
            optionOrderJson: order.optionOrderJson,
          })),
        });
      }
      await tx.examTaskParticipant.update({
        where: { taskId_employeeId: { taskId: data.taskId, employeeId: data.employeeId } },
        data: { attemptCount: { increment: 1 } },
      });
      return created;
    }, TX_OPTIONS);
  }

  /** 惰性超时：把该任务下已过 deadline 仍在作答的记录置 EXPIRED，submittedAt = deadlineAt */
  async expireOverdue(taskId: string, now: Date): Promise<number> {
    const overdue = await this.prisma.examAttempt.findMany({
      where: { taskId, status: 'IN_PROGRESS', deadlineAt: { lt: now } },
      select: { id: true, deadlineAt: true },
    });
    if (overdue.length === 0) return 0;
    await this.prisma.$transaction(
      overdue.map((row) =>
        this.prisma.examAttempt.updateMany({
          where: { id: row.id, status: 'IN_PROGRESS' },
          data: { status: 'EXPIRED', submittedAt: row.deadlineAt, version: { increment: 1 } },
        }),
      ),
    );
    return overdue.length;
  }

  /** 惰性超时（我的考试）：本人所有已过 deadline 仍在作答的记录置 EXPIRED */
  async expireOverdueOfEmployee(employeeId: string, now: Date): Promise<number> {
    const overdue = await this.prisma.examAttempt.findMany({
      where: { employeeId, status: 'IN_PROGRESS', deadlineAt: { lt: now } },
      select: { id: true, deadlineAt: true },
    });
    if (overdue.length === 0) return 0;
    await this.prisma.$transaction(
      overdue.map((row) =>
        this.prisma.examAttempt.updateMany({
          where: { id: row.id, status: 'IN_PROGRESS' },
          data: { status: 'EXPIRED', submittedAt: row.deadlineAt, version: { increment: 1 } },
        }),
      ),
    );
    return overdue.length;
  }

  /** 单条惰性超时（读详情/交卷前）：把本人这条已过期的记录置 EXPIRED */
  async expireOne(id: string, deadlineAt: Date, now: Date): Promise<boolean> {
    if (deadlineAt.getTime() >= now.getTime()) return false;
    const updated = await this.prisma.examAttempt.updateMany({
      where: { id, status: 'IN_PROGRESS', deadlineAt: { lt: now } },
      data: { status: 'EXPIRED', submittedAt: deadlineAt, version: { increment: 1 } },
    });
    return updated.count === 1;
  }

  questions(paperId: string): Promise<PaperQuestionRow[]> {
    return this.prisma.examPaperQuestion.findMany({
      where: { paperId },
      select: answerQuestionSelect,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  answers(attemptId: string) {
    return this.prisma.examAttemptAnswer.findMany({
      where: { attemptId },
      select: { paperQuestionId: true, answerJson: true, answeredAt: true },
      orderBy: { answeredAt: 'asc' },
    });
  }

  /**
   * 保存答案：逐题 upsert，只有「新 answeredAt 晚于已存」才覆盖。
   * 返回实际落库条数与最新已作答题数（同步 attempt 冗余计数。
   */
  async saveAnswers(
    attemptId: string,
    items: AnswerWriteData[],
    now: Date,
  ): Promise<{ savedCount: number; answeredCount: number }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.examAttemptAnswer.findMany({
        where: { attemptId, paperQuestionId: { in: items.map((item) => item.paperQuestionId) } },
        select: { paperQuestionId: true, answeredAt: true },
      });
      const stored = new Map(existing.map((row) => [row.paperQuestionId, row.answeredAt.getTime()]));

      let savedCount = 0;
      for (const item of items) {
        const prev = stored.get(item.paperQuestionId);
        if (prev !== undefined && item.answeredAt.getTime() <= prev) continue;
        await tx.examAttemptAnswer.upsert({
          where: { attemptId_paperQuestionId: { attemptId, paperQuestionId: item.paperQuestionId } },
          create: {
            attemptId,
            paperQuestionId: item.paperQuestionId,
            questionId: item.questionId,
            answerJson: item.answerJson,
            answeredAt: item.answeredAt,
          },
          update: { answerJson: item.answerJson, answeredAt: item.answeredAt },
        });
        savedCount += 1;
      }

      const answeredCount = await tx.examAttemptAnswer.count({ where: { attemptId } });
      await tx.examAttempt.update({
        where: { id: attemptId },
        data: { answeredCount, lastSavedAt: savedCount > 0 ? now : undefined },
      });
      return { savedCount, answeredCount };
    }, TX_OPTIONS);
  }

  /**
   * 交卷：IN_PROGRESS → SUBMITTED（幂等：已交卷返回 false，由 service 读现状返回）。
   * 同事务写 `exam.attempt.submitted` 事件（M5-06）：业务回滚则事件不落库，重复提交不重发。
   */
  async markSubmitted(attemptId: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const attempt = await tx.examAttempt.findUnique({
        where: { id: attemptId },
        select: {
          id: true,
          taskId: true,
          paperId: true,
          employeeId: true,
          answeredCount: true,
          task: { select: { code: true, titleZh: true } },
          employee: {
            select: {
              employeeNo: true,
              displayName: true,
              deptId: true,
              dept: { select: { nameZh: true } },
            },
          },
        },
      });
      if (!attempt) return false;

      const updated = await tx.examAttempt.updateMany({
        where: { id: attemptId, status: 'IN_PROGRESS' },
        data: { status: 'SUBMITTED', submittedAt: now, version: { increment: 1 } },
      });
      if (updated.count !== 1) return false;

      const questionCount = await tx.examPaperQuestion.count({
        where: { paperId: attempt.paperId },
      });
      await this.outbox.enqueue(tx, {
        eventType: 'exam.attempt.submitted',
        aggregateId: attempt.id,
        occurredAt: now,
        payload: {
          attemptId: attempt.id,
          taskId: attempt.taskId,
          taskCode: attempt.task.code,
          taskName: attempt.task.titleZh,
          employeeId: attempt.employeeId,
          employeeNo: attempt.employee.employeeNo,
          employeeName: attempt.employee.displayName,
          deptId: attempt.employee.deptId,
          deptName: attempt.employee.dept.nameZh,
          paperId: attempt.paperId,
          submittedAt: now.toISOString(),
          questionCount,
          answeredCount: attempt.answeredCount,
        },
      });
      return true;
    }, TX_OPTIONS);
  }

  /** 心跳：刷新活跃时间；断线（距上次活跃 > 90s）累加 interruptedCount */
  async heartbeat(attemptId: string, now: Date, interrupted: boolean) {
    const row = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, status: true, deadlineAt: true, interruptedCount: true },
    });
    if (!row) return null;
    await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        lastSavedAt: now,
        ...(interrupted ? { interruptedCount: { increment: 1 } } : {}),
      },
    });
    return row;
  }

  /** 管理端进度：参与人快照 + 每人的作答记录（一次查完，内存里按人取最新一次） */
  async progressSource(taskId: string, extraWhere: Prisma.ExamTaskParticipantWhereInput | null) {
    const [participants, attempts] = await Promise.all([
      this.prisma.examTaskParticipant.findMany({
        where: extraWhere ? { AND: [{ taskId }, extraWhere] } : { taskId },
        select: {
          employeeId: true,
          attemptCount: true,
          employee: {
            select: {
              employeeNo: true,
              displayName: true,
              positionName: true,
              dept: { select: { nameZh: true } },
              user: { select: { id: true, status: true } },
            },
          },
        },
        orderBy: { employee: { employeeNo: 'asc' } },
      }),
      this.prisma.examAttempt.findMany({
        where: { taskId },
        select: {
          id: true,
          employeeId: true,
          attemptNo: true,
          status: true,
          startedAt: true,
          submittedAt: true,
          deadlineAt: true,
          answeredCount: true,
          score: true,
          passed: true,
          /** M3-07 防作弊：切屏次数 */
          switchCount: true,
        },
      }),
    ]);
    return { participants, attempts };
  }

  /** 「我的考试」：本人参与的所有任务（含已关闭/已过期，前端分组显示） */
  myExams(employeeId: string): Promise<MyExamRow[]> {
    return this.prisma.examTaskParticipant.findMany({
      where: { employeeId, task: { is: { deletedAt: null } } },
      select: myExamSelect,
      orderBy: [{ task: { endAt: 'desc' } }],
    });
  }

  /** 本人这些任务下所有作答记录（用于判定分组与剩余次数） */
  myAttempts(employeeId: string, taskIds: string[]) {
    return this.prisma.examAttempt.findMany({
      where: { employeeId, taskId: { in: taskIds } },
      select: {
        id: true,
        taskId: true,
        attemptNo: true,
        status: true,
        startedAt: true,
        submittedAt: true,
        deadlineAt: true,
        answeredCount: true,
        // M3-06 判分与成绩发布（员工端仅发布后可见分数）
        gradingStatus: true,
        score: true,
        passed: true,
        publishedAt: true,
      },
      orderBy: [{ taskId: 'asc' }, { attemptNo: 'desc' }],
    });
  }

  /** 顺序快照（M3-07）：本次作答的题序与选项序 */
  questionOrders(attemptId: string) {
    return this.prisma.examAttemptQuestion.findMany({
      where: { attemptId },
      select: { paperQuestionId: true, sortOrder: true, optionOrderJson: true },
    });
  }

  /** 切屏事件（M3-07）：只追加，并同步 attempt 上的累计次数 */
  async appendEvents(
    attemptId: string,
    items: { kind: ExamAttemptEventKind; durationSeconds: number | null }[],
    now: Date,
    userAgent: string | null,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await tx.examAttemptEvent.createMany({
        data: items.map((item) => ({
          attemptId,
          kind: item.kind,
          occurredAt: now,
          durationSeconds: item.durationSeconds,
          userAgent,
        })),
      });
      const updated = await tx.examAttempt.update({
        where: { id: attemptId },
        data: { switchCount: { increment: items.length }, lastSwitchAt: now },
        select: { switchCount: true },
      });
      return updated.switchCount;
    });
  }

  /** 切屏事件明细（管理端，时间倒序，最多 200 条） */
  async eventDetail(attemptId: string, take: number) {
    const [attempt, items, total] = await Promise.all([
      this.prisma.examAttempt.findUnique({
        where: { id: attemptId },
        select: { id: true, taskId: true, switchCount: true, lastSwitchAt: true },
      }),
      this.prisma.examAttemptEvent.findMany({
        where: { attemptId },
        select: { id: true, kind: true, occurredAt: true, durationSeconds: true, userAgent: true },
        orderBy: { occurredAt: 'desc' },
        take,
      }),
      this.prisma.examAttemptEvent.count({ where: { attemptId } }),
    ]);
    return { attempt, items, total };
  }

  /**
   * 员工 360 考试块（M1-09）：该员工**已发布**的作答记录，按发布时间倒序。
   * 只取 `publishedAt` 非空，与员工端「我的考试」同一可见口径，避免 360 绕过成绩发布控制点。
   */
  publishedByEmployee(employeeId: string, take: number) {
    return this.prisma.examAttempt.findMany({
      where: { employeeId, publishedAt: { not: null } },
      select: {
        id: true,
        taskId: true,
        attemptNo: true,
        status: true,
        submittedAt: true,
        score: true,
        passed: true,
        gradingStatus: true,
        publishedAt: true,
        task: { select: { code: true, titleZh: true, titleVi: true, titleEn: true } },
        paper: {
          select: {
            code: true,
            titleZh: true,
            titleVi: true,
            titleEn: true,
            totalScore: true,
            passScore: true,
          },
        },
      },
      orderBy: [{ publishedAt: 'desc' }, { submittedAt: 'desc' }],
      take,
    });
  }

  /** 员工 360 考试块：已发布成绩总数（区块 total 用，与 items 的 take 无关） */
  countPublishedByEmployee(employeeId: string): Promise<number> {
    return this.prisma.examAttempt.count({
      where: { employeeId, publishedAt: { not: null } },
    });
  }

  /** 员工 360 考试块：已交卷但成绩未发布的条数（判分中 / 待发布，只给数量不给分数） */
  countUnpublishedByEmployee(employeeId: string): Promise<number> {
    return this.prisma.examAttempt.count({
      where: {
        employeeId,
        publishedAt: null,
        status: { in: ['SUBMITTED', 'EXPIRED'] },
      },
    });
  }
}