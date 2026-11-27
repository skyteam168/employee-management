import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_RETRY_BACKOFF_MINUTES,
  type WebhookDeliveryStatus,
  type WebhookEnvelope,
  type WebhookSubscribableEventType,
} from '@em/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OutboxSecretService } from './outbox-secret.service';
import { computeWebhookSignature } from './outbox-signature.util';

/**
 * Outbox 投递器（M5-06）：进程内轮询 + 写库后立即触发，不引入 @nestjs/schedule / BullMQ。
 *
 * 每轮流程：回收僵死 SENDING → 逐条 CAS 抢占（status + attemptCount 双条件）
 * → 发 HTTP（5s 超时）→ 按响应落 SUCCESS / FAILED（退避）/ DEAD。
 * 退避 1/5/15/60/360 分钟，满 5 次进死信；其余 4xx 重试无意义直接死信。
 */
const DEFAULT_INTERVAL_MS = 5000;
const BATCH_SIZE = 20;
const CLAIM_BATCH = 5;
const SEND_TIMEOUT_MS = 5000;
/** SENDING 超过该时长未落地视为僵死（进程崩溃或请求卡住），下一轮可重新抢占 */
const STALE_SENDING_MS = 120_000;
const ERROR_MAX_LENGTH = 500;

type DeliveryRow = {
  id: string;
  subscriptionId: string;
};

/** 手动投递（测试发送 / 重发）的落地结果，供管理端同步回显 */
export interface OutboxDeliverNowResult {
  deliveryId: string;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  responseStatus: number | null;
  latencyMs: number | null;
  lastError: string | null;
  nextRetryAt: Date | null;
  deliveredAt: Date | null;
}

@Injectable()
export class OutboxDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: OutboxSecretService,
  ) {}

  onModuleInit(): void {
    const raw = Number(process.env.OUTBOX_POLL_INTERVAL_MS);
    const intervalMs = Number.isFinite(raw) && raw >= 500 ? raw : DEFAULT_INTERVAL_MS;
    this.timer = setInterval(() => void this.tick(), intervalMs);
    // 不让轮询计时器拖住进程退出
    this.timer.unref?.();
    this.logger.log(`Outbox 投递轮询已启动，间隔 ${intervalMs}ms`);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 业务事务写入后立即触发一轮，避免干等 5s；与定时轮询共用 ticking 保护 */
  kick(): void {
    setImmediate(() => void this.tick());
  }

  /**
   * 管理端「测试发送 / 手动重发」用：同步抢占并投递一条，返回落地后的状态。
   * 与轮询共用同一套 CAS 抢占（status + attemptCount），两边不会重复发；
   * 记录已在 SENDING（正被轮询发送）时直接返回当前快照，调用方按状态展示即可。
   */
  async deliverNow(deliveryId: string): Promise<OutboxDeliverNowResult | null> {
    const current = await this.prisma.outboxDelivery.findUnique({
      where: { id: deliveryId },
      select: { id: true, status: true, attemptCount: true },
    });
    if (!current) return null;

    if (current.status !== 'SENDING') {
      const claimed = await this.prisma.outboxDelivery.updateMany({
        where: { id: current.id, status: current.status, attemptCount: current.attemptCount },
        data: { status: 'SENDING', attemptCount: { increment: 1 }, nextRetryAt: null },
      });
      if (claimed.count === 1) {
        await this.deliver({ id: current.id, attemptCount: current.attemptCount + 1 });
      }
    }
    return this.snapshot(deliveryId);
  }

  private async snapshot(deliveryId: string): Promise<OutboxDeliverNowResult | null> {
    const row = await this.prisma.outboxDelivery.findUnique({
      where: { id: deliveryId },
      select: {
        id: true,
        status: true,
        attemptCount: true,
        responseStatus: true,
        latencyMs: true,
        lastError: true,
        nextRetryAt: true,
        deliveredAt: true,
      },
    });
    if (!row) return null;
    return {
      deliveryId: row.id,
      status: row.status as WebhookDeliveryStatus,
      attemptCount: row.attemptCount,
      responseStatus: row.responseStatus,
      latencyMs: row.latencyMs,
      lastError: row.lastError,
      nextRetryAt: row.nextRetryAt,
      deliveredAt: row.deliveredAt,
    };
  }

  /** 跑一轮；上一轮没结束时直接跳过，不排队堆积 */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.recoverStale();
      for (let i = 0; i < BATCH_SIZE; i += 1) {
        const claimed = await this.claimNext();
        if (!claimed) break;
        await this.deliver(claimed);
      }
    } catch (error) {
      // 单轮异常不能打死轮询，记录后等下一轮
      this.logger.error(`Outbox 轮询异常：${(error as Error).message}`);
    } finally {
      this.ticking = false;
    }
  }

  /** 僵死 SENDING 回收：已达上限的进死信，其余回到可重试队列 */
  private async recoverStale(): Promise<void> {
    const cutoff = new Date(Date.now() - STALE_SENDING_MS);
    const staleWhere = { status: 'SENDING', updatedAt: { lt: cutoff } };

    await this.prisma.outboxDelivery.updateMany({
      where: { ...staleWhere, attemptCount: { gte: WEBHOOK_MAX_ATTEMPTS } },
      data: { status: 'DEAD', lastError: '投递未落库（进程重启或请求超时），已达最大尝试次数' },
    });
    const retried = await this.prisma.outboxDelivery.updateMany({
      where: staleWhere,
      data: {
        status: 'FAILED',
        nextRetryAt: new Date(),
        lastError: '投递未落库（进程重启或请求超时），已重新入队',
      },
    });
    if (retried.count > 0) {
      this.logger.warn(`回收僵死投递 ${retried.count} 条`);
    }
  }

  /**
   * 抢占一条待投记录：先读候选，再 updateMany 带 status + attemptCount 双条件，
   * 避免多实例/重发并发重复投递同一份。
   */
  private async claimNext(): Promise<{ id: string; attemptCount: number } | null> {
    const now = new Date();
    const candidates = await this.prisma.outboxDelivery.findMany({
      where: {
        status: { in: ['PENDING', 'FAILED'] },
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
      },
      orderBy: [{ nextRetryAt: 'asc' }, { createdAt: 'asc' }],
      take: CLAIM_BATCH,
      select: { id: true, status: true, attemptCount: true },
    });

    for (const candidate of candidates) {
      const res = await this.prisma.outboxDelivery.updateMany({
        where: {
          id: candidate.id,
          status: candidate.status as WebhookDeliveryStatus,
          attemptCount: candidate.attemptCount,
        },
        data: { status: 'SENDING', attemptCount: { increment: 1 } },
      });
      if (res.count === 1) {
        return { id: candidate.id, attemptCount: candidate.attemptCount + 1 };
      }
    }
    return null;
  }

  private async deliver(delivery: { id: string; attemptCount: number }): Promise<void> {
    const row = await this.prisma.outboxDelivery.findUnique({
      where: { id: delivery.id },
      include: { event: true, subscription: true },
    });
    if (!row) return;

    // 订阅停用只影响新事件，在途投递继续发（方案 5.2）
    let signingKey: string;
    try {
      signingKey = this.vault.decrypt(row.subscription.secretCipher);
    } catch (error) {
      await this.markDead(
        { id: row.id, subscriptionId: row.subscriptionId },
        null,
        `密钥解密失败：${(error as Error).message}`,
      );
      return;
    }

    const envelope: WebhookEnvelope = {
      id: row.event.id,
      type: row.event.eventType as WebhookSubscribableEventType,
      occurredAt: row.event.occurredAt.toISOString(),
      aggregate: { type: row.event.aggregateType, id: row.event.aggregateId },
      attempt: delivery.attemptCount,
      deliveryId: row.id,
      data: (row.event.payload ?? {}) as unknown as Record<string, unknown>,
    };
    const rawBody = JSON.stringify(envelope);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = computeWebhookSignature(signingKey, timestamp, rawBody);
    const startedAt = Date.now();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    try {
      const response = await fetch(row.subscription.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'user-agent': 'FlyknitBuddy-Webhook/1.0',
          'x-flyknit-event': row.event.eventType,
          'x-flyknit-event-id': row.event.id,
          'x-flyknit-delivery-id': row.id,
          'x-flyknit-timestamp': String(timestamp),
          'x-flyknit-signature': `sha256=${signature}`,
        },
        body: rawBody,
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      // 读掉响应体，避免连接悬挂
      await response.text().catch(() => '');

      if (response.status >= 200 && response.status < 300) {
        await this.markSuccess(row, response.status, latencyMs);
        return;
      }

      // 408 / 429 / 5xx 视为可重试，其余 4xx 重试无意义
      const retryable =
        response.status === 408 || response.status === 429 || response.status >= 500;
      await this.markFailure(
        { id: row.id, subscriptionId: row.subscriptionId },
        delivery.attemptCount,
        retryable,
        response.status,
        `HTTP ${response.status}`,
        latencyMs,
      );
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const isAbort = (error as Error).name === 'AbortError';
      await this.markFailure(
        { id: row.id, subscriptionId: row.subscriptionId },
        delivery.attemptCount,
        true,
        null,
        isAbort ? `请求超时（>${SEND_TIMEOUT_MS}ms）` : `网络错误：${(error as Error).message}`,
        latencyMs,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async markSuccess(
    row: { id: string; subscriptionId: string },
    responseStatus: number,
    latencyMs: number,
  ): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.outboxDelivery.update({
        where: { id: row.id },
        data: {
          status: 'SUCCESS',
          responseStatus,
          latencyMs,
          lastError: null,
          nextRetryAt: null,
          deliveredAt: now,
        },
      }),
      this.prisma.webhookSubscription.update({
        where: { id: row.subscriptionId },
        data: { lastDeliveredAt: now, failureStreak: 0 },
      }),
    ]);
    this.logger.debug(`投递成功 ${row.id} → HTTP ${responseStatus}（${latencyMs}ms）`);
  }

  private async markFailure(
    row: DeliveryRow,
    attemptCount: number,
    retryable: boolean,
    responseStatus: number | null,
    error: string,
    latencyMs: number,
  ): Promise<void> {
    const now = new Date();
    const exhausted = attemptCount >= WEBHOOK_MAX_ATTEMPTS;
    const dead = !retryable || exhausted;

    const data = dead
      ? {
          status: 'DEAD',
          responseStatus,
          latencyMs,
          lastError: this.clip(error),
          nextRetryAt: null,
        }
      : {
          status: 'FAILED',
          responseStatus,
          latencyMs,
          lastError: this.clip(error),
          nextRetryAt: new Date(
            now.getTime() +
              WEBHOOK_RETRY_BACKOFF_MINUTES[Math.min(attemptCount, WEBHOOK_MAX_ATTEMPTS) - 1] * 60_000,
          ),
        };

    await this.prisma.$transaction([
      this.prisma.outboxDelivery.update({ where: { id: row.id }, data }),
      this.prisma.webhookSubscription.update({
        where: { id: row.subscriptionId },
        data: { lastFailedAt: now, failureStreak: { increment: 1 } },
      }),
    ]);

    if (dead) {
      this.logger.warn(`投递进死信 ${row.id}（第 ${attemptCount} 次）：${error}`);
    } else {
      this.logger.warn(
        `投递失败待重试 ${row.id}（第 ${attemptCount} 次），下次 ${data.nextRetryAt?.toISOString()}：${error}`,
      );
    }
  }

  private async markDead(
    row: DeliveryRow,
    responseStatus: number | null,
    error: string,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.outboxDelivery.update({
        where: { id: row.id },
        data: {
          status: 'DEAD',
          responseStatus,
          lastError: this.clip(error),
          nextRetryAt: null,
        },
      }),
      this.prisma.webhookSubscription.update({
        where: { id: row.subscriptionId },
        data: { lastFailedAt: new Date(), failureStreak: { increment: 1 } },
      }),
    ]);
    this.logger.warn(`投递进死信 ${row.id}：${error}`);
  }

  private clip(text: string): string {
    return text.length > ERROR_MAX_LENGTH ? `${text.slice(0, ERROR_MAX_LENGTH - 1)}…` : text;
  }
}