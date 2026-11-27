import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ExamGradingService } from './exam-grading.service';

/** 队列轮询间隔：交卷后最迟 1s 开始判分 */
const DRAIN_INTERVAL_MS = 1000;
/** 兜底扫描间隔：进程重启 / 队列丢失也不会漏判 */
const SWEEP_INTERVAL_MS = 30_000;
/** 只兜底「交卷已超过 60s 仍没判过分」的作答，避免与正常队列抢答 */
const SWEEP_MIN_AGE_MS = 60_000;
const SWEEP_BATCH = 50;

/**
 * M6-14：交卷自动判分改为后台异步执行。
 *
 * 背景：压测（M6-01）显示交卷同步判分把 P95 拉到 1.5s 以上，并在连接池饱和时抛错。
 * 现在交卷请求只负责落库 + 入队，判分在后台按 1s 周期串行执行：
 * - 进程内内存队列，去重（同一份作答只排一次）；
 * - 每 30s 兜底扫描「已交卷、从未判分、交卷超过 60s」的作答，进程重启不丢；
 * - 判分本身幂等（`recomputeAuto`），成绩列表/详情页另有 `ensureAutoGraded` 兜底。
 */
@Injectable()
export class ExamGradingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExamGradingWorker.name);
  private readonly queue: string[] = [];
  private readonly queued = new Set<string>();
  private drainTimer: ReturnType<typeof setInterval> | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private draining = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly grading: ExamGradingService,
  ) {}

  onModuleInit(): void {
    this.drainTimer = setInterval(() => void this.drain(), DRAIN_INTERVAL_MS);
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.drainTimer.unref?.();
    this.sweepTimer.unref?.();
    this.logger.log(`交卷判分队列已启动（${DRAIN_INTERVAL_MS}ms 轮询，${SWEEP_INTERVAL_MS}ms 兜底扫描）`);
  }

  onModuleDestroy(): void {
    if (this.drainTimer) clearInterval(this.drainTimer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.drainTimer = null;
    this.sweepTimer = null;
  }

  /** 交卷后调用：只入队，不阻塞响应 */
  enqueue(attemptId: string): void {
    if (this.queued.has(attemptId)) return;
    this.queued.add(attemptId);
    this.queue.push(attemptId);
  }

  /** 供观测/排障：当前积压份数 */
  get backlog(): number {
    return this.queue.length;
  }

  private async drain(): Promise<void> {
    if (this.draining || this.queue.length === 0) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        const attemptId = this.queue.shift() as string;
        try {
          await this.grading.gradeOnSubmit(attemptId);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          // 不静默：留下可检索日志，交给 30s 兜底扫描重试
          this.logger.error(`异步判分失败 attemptId=${attemptId}：${reason}`);
        } finally {
          this.queued.delete(attemptId);
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private async sweep(): Promise<void> {
    try {
      const rows = await this.prisma.examAttempt.findMany({
        where: {
          status: { in: ['SUBMITTED', 'EXPIRED'] },
          objectiveScore: null,
          gradedAt: null,
          submittedAt: { lt: new Date(Date.now() - SWEEP_MIN_AGE_MS) },
        },
        select: { id: true },
        orderBy: { submittedAt: 'asc' },
        take: SWEEP_BATCH,
      });
      if (rows.length === 0) return;
      this.logger.warn(`兜底扫描发现 ${rows.length} 份未判分作答，重新入队`);
      for (const row of rows) this.enqueue(row.id);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`兜底扫描失败：${reason}`);
    }
  }
}