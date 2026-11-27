import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** M6-14（修压测 P0）：交互式事务等待/超时（Prisma 默认 maxWait 仅 2s，集中交卷时直接超时） */
const TX_OPTIONS = { maxWait: 15_000, timeout: 30_000 } as const;

/**
 * 阅卷题目投影（M3-06）：含标准答案、解析与评分表。
 * **只允许阅卷接口使用**，作答端一律走 `answerQuestionSelect`（不含答案），避免泄题。
 */
export const gradingQuestionSelect = {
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
      answerZh: true,
      answerVi: true,
      analysisZh: true,
      analysisVi: true,
      options: {
        select: {
          optionKey: true,
          textZh: true,
          textVi: true,
          textEn: true,
          imageKey: true,
          isCorrect: true,
          sortOrder: true,
        },
        orderBy: { sortOrder: 'asc' as const },
      },
      rubrics: {
        select: { itemZh: true, itemVi: true, maxScore: true, sortOrder: true },
        orderBy: { sortOrder: 'asc' as const },
      },
    },
  },
} satisfies Prisma.ExamPaperQuestionSelect;

export type GradingQuestionRow = Prisma.ExamPaperQuestionGetPayload<{ select: typeof gradingQuestionSelect }>;

/** 阅卷详情：作答 + 任务 + 试卷 + 学员 + 答案明细 */
export const gradingAttemptSelect = {
  id: true,
  taskId: true,
  paperId: true,
  employeeId: true,
  attemptNo: true,
  status: true,
  startedAt: true,
  submittedAt: true,
  answeredCount: true,
  objectiveScore: true,
  score: true,
  passed: true,
  gradingStatus: true,
  gradedAt: true,
  gradedBy: true,
  publishedAt: true,
  publishedBy: true,
  task: { select: { code: true, titleZh: true, titleVi: true } },
  paper: { select: { titleZh: true, totalScore: true, passScore: true } },
  employee: {
    select: {
      employeeNo: true,
      displayName: true,
      dept: { select: { nameZh: true, nameVi: true } },
      position: { select: { nameZh: true, nameVi: true } },
    },
  },
  answers: {
    select: {
      id: true,
      paperQuestionId: true,
      answerJson: true,
      answeredAt: true,
      score: true,
      autoGraded: true,
      gradedBy: true,
      gradedAt: true,
      comment: true,
    },
  },
} satisfies Prisma.ExamAttemptSelect;

export type GradingAttemptRow = Prisma.ExamAttemptGetPayload<{ select: typeof gradingAttemptSelect }>;

/** 阅卷列表：作答摘要 + 学员 + 答案分数摘要（用于算待评题数） */
export const gradingListSelect = {
  id: true,
  taskId: true,
  paperId: true,
  attemptNo: true,
  status: true,
  submittedAt: true,
  answeredCount: true,
  objectiveScore: true,
  score: true,
  passed: true,
  gradingStatus: true,
  gradedAt: true,
  publishedAt: true,
  employee: {
    select: {
      id: true,
      employeeNo: true,
      displayName: true,
      dept: { select: { nameZh: true, nameVi: true } },
      position: { select: { nameZh: true, nameVi: true } },
    },
  },
  answers: { select: { paperQuestionId: true, score: true, autoGraded: true } },
} satisfies Prisma.ExamAttemptSelect;

export type GradingListRow = Prisma.ExamAttemptGetPayload<{ select: typeof gradingListSelect }>;

/** 人工评分写入 */
export interface ManualScoreWrite {
  paperQuestionId: string;
  questionId: string;
  score: number;
  comment: string | null;
}

/** 自动判分写入：已有分行为 update，未作答但需记分的行为 create */
export interface AutoScoreWrite {
  paperQuestionId: string;
  questionId: string;
  answerId?: string;
  score: number;
  create: boolean;
}

/** 判分汇总写回 */
export interface GradingAggregateWrite {
  objectiveScore: number;
  graded: boolean;
  score: number | null;
  passed: boolean | null;
}

@Injectable()
export class ExamGradingRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 任务（含试卷及格线）；数据范围由 service 用 taskVisible 复判 */
  findTask(taskId: string) {
    return this.prisma.examTask.findFirst({
      where: { id: taskId, deletedAt: null },
      select: {
        id: true,
        code: true,
        titleZh: true,
        titleVi: true,
        status: true,
        startAt: true,
        endAt: true,
        paper: { select: { id: true, totalScore: true, passScore: true } },
      },
    });
  }

  async taskVisible(taskId: string, where: Prisma.ExamTaskWhereInput | null): Promise<boolean> {
    if (!where) return true;
    const row = await this.prisma.examTask.findFirst({
      where: { AND: [{ id: taskId, deletedAt: null }, where] },
      select: { id: true },
    });
    return Boolean(row);
  }

  /** 某任务下已交卷 / 已超时的作答（列表与指标卡共用；按人取最新一次在 service 内做） */
  attemptsOfTask(taskId: string): Promise<GradingListRow[]> {
    return this.prisma.examAttempt.findMany({
      where: { taskId, status: { in: ['SUBMITTED', 'EXPIRED'] } },
      select: gradingListSelect,
      orderBy: [{ submittedAt: 'desc' }, { attemptNo: 'desc' }],
    });
  }

  countInProgress(taskId: string): Promise<number> {
    return this.prisma.examAttempt.count({ where: { taskId, status: 'IN_PROGRESS' } });
  }

  /** 待补齐自动判分的作答：从未判过客观题（objectiveScore 为空）且未发布 */
  attemptsNeedAutoGrade(taskId: string) {
    return this.prisma.examAttempt.findMany({
      where: { taskId, status: { in: ['SUBMITTED', 'EXPIRED'] }, gradingStatus: 'PENDING', objectiveScore: null },
      select: { id: true },
    });
  }

  findAttempt(attemptId: string): Promise<GradingAttemptRow | null> {
    return this.prisma.examAttempt.findUnique({ where: { id: attemptId }, select: gradingAttemptSelect });
  }

  /** 阅卷题目（含标准答案）：按试卷一次取全 */
  questionsOfPaper(paperId: string): Promise<GradingQuestionRow[]> {
    return this.prisma.examPaperQuestion.findMany({
      where: { paperId },
      select: gradingQuestionSelect,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  /** 写回自动判分结果 + 作答汇总（单事务，先写分明细再写汇总） */
  async applyAutoGrading(
    attemptId: string,
    writes: AutoScoreWrite[],
    aggregate: GradingAggregateWrite,
    now: Date,
    graderId: string | null,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      for (const write of writes) {
        if (write.create) {
          await tx.examAttemptAnswer.create({
            data: {
              attemptId,
              paperQuestionId: write.paperQuestionId,
              questionId: write.questionId,
              answerJson: '{}',
              answeredAt: now,
              score: write.score,
              autoGraded: true,
              gradedAt: now,
            },
          });
        } else if (write.answerId) {
          await tx.examAttemptAnswer.update({
            where: { id: write.answerId },
            data: { score: write.score, autoGraded: true, gradedAt: now },
          });
        }
      }

      await tx.examAttempt.update({
        where: { id: attemptId },
        data: {
          objectiveScore: aggregate.objectiveScore,
          gradingStatus: aggregate.graded ? 'GRADED' : 'PENDING',
          score: aggregate.graded ? aggregate.score : null,
          passed: aggregate.graded ? aggregate.passed : null,
          gradedAt: aggregate.graded ? now : null,
          gradedBy: aggregate.graded ? graderId : null,
        },
      });
    }, TX_OPTIONS);
  }

  /** 写回人工评分明细（无答案行时补一行，answerJson 记 `{}` 表示学员未作答）；汇总另行写回 */
  async upsertManualScores(
    attemptId: string,
    writes: ManualScoreWrite[],
    now: Date,
    graderId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      for (const write of writes) {
        await tx.examAttemptAnswer.upsert({
          where: {
            attemptId_paperQuestionId: { attemptId, paperQuestionId: write.paperQuestionId },
          },
          create: {
            attemptId,
            paperQuestionId: write.paperQuestionId,
            questionId: write.questionId,
            answerJson: '{}',
            answeredAt: now,
            score: write.score,
            autoGraded: false,
            gradedBy: graderId,
            gradedAt: now,
            comment: write.comment,
          },
          update: {
            score: write.score,
            autoGraded: false,
            gradedBy: graderId,
            gradedAt: now,
            comment: write.comment,
          },
        });
      }
    });
  }

  /** 单条发布：只对已判分且未发布的生效 */
  async publishOne(attemptId: string, publisherId: string, now: Date): Promise<boolean> {
    const updated = await this.prisma.examAttempt.updateMany({
      where: { id: attemptId, gradingStatus: 'GRADED', publishedAt: null },
      data: { publishedAt: now, publishedBy: publisherId },
    });
    return updated.count === 1;
  }

  /** 按任务批量发布：返回 [已发布, 跳过（未判分完成/已发布）] */
  async publishByTask(taskId: string, publisherId: string, now: Date): Promise<{ published: number; skipped: number }> {
    const where: Prisma.ExamAttemptWhereInput = {
      taskId,
      status: { in: ['SUBMITTED', 'EXPIRED'] },
      gradingStatus: 'GRADED',
      publishedAt: null,
    };
    const [total, publishable] = await this.prisma.$transaction([
      this.prisma.examAttempt.count({ where: { taskId, status: { in: ['SUBMITTED', 'EXPIRED'] } } }),
      this.prisma.examAttempt.updateMany({ where, data: { publishedAt: now, publishedBy: publisherId } }),
    ]);
    return { published: publishable.count, skipped: Math.max(0, total - publishable.count) };
  }

  /** 按 id 批量发布（勾选发布） */
  async publishMany(attemptIds: string[], publisherId: string, now: Date): Promise<{ published: number; skipped: number }> {
    if (attemptIds.length === 0) return { published: 0, skipped: 0 };
    const publishable = await this.prisma.examAttempt.count({
      where: { id: { in: attemptIds }, gradingStatus: 'GRADED', publishedAt: null },
    });
    await this.prisma.examAttempt.updateMany({
      where: { id: { in: attemptIds }, gradingStatus: 'GRADED', publishedAt: null },
      data: { publishedAt: now, publishedBy: publisherId },
    });
    return { published: publishable, skipped: attemptIds.length - publishable };
  }

  /** 阅卷人姓名（评语展示用）：按 userId 取账号关联员工姓名 */
  async graderNames(userIds: string[]): Promise<Map<string, string>> {
    const ids = Array.from(new Set(userIds.filter((id) => Boolean(id))));
    if (ids.length === 0) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, username: true, displayName: true, employee: { select: { displayName: true } } },
    });
    return new Map(users.map((user) => [user.id, user.employee?.displayName ?? user.displayName]));
  }
}