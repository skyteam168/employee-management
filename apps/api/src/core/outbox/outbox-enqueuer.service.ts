import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ERRORS, WEBHOOK_EVENT_AGGREGATE, type WebhookEventType } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { OutboxDispatcher } from './outbox-dispatcher.service';

/**
 * 事件入队器（M5-06）：在业务事务里写 outbox_event，并按订阅的事件类型生成投递记录。
 * 与业务写在同一个事务 → 业务回滚则事件不落库；进程崩溃也不丢事件（重启后轮询补投）。
 *
 * 载荷合规由代码兜底：递归扫描键名，命中敏感键直接抛 OUTBOX_PAYLOAD_SENSITIVE（rule.md §10.4）。
 */
export interface OutboxEnqueueInput {
  eventType: WebhookEventType;
  /** 业务单据 id（考试作答 id / 考核记录 id / 员工 id / 评选 id） */
  aggregateId: string;
  /** 默认按 WEBHOOK_EVENT_AGGREGATE 推导 */
  aggregateType?: string;
  /** 只含 ID 与摘要，不含姓名以外的敏感字段 */
  payload: Record<string, unknown>;
  occurredAt?: Date;
}

const SENSITIVE_KEY_PATTERN =
  /^(id_?card|id_?number|id_?no|phone|mobile|tel|telephone|address|addr|photo|photo_?url|avatar|email|mail|bank|bank_?card|bank_?account|password|pwd|token|secret|signature)/i;

/** 递归扫描载荷键名，命中敏感键即抛业务异常（导出让探针可直接自检） */
export function assertPayloadHasNoSensitiveKey(value: unknown, path = 'payload'): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertPayloadHasNoSensitiveKey(item, `${path}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      throw new BizException(ERRORS.OUTBOX_PAYLOAD_SENSITIVE, `敏感字段：${path}.${key}`);
    }
    assertPayloadHasNoSensitiveKey(child, `${path}.${key}`);
  }
}

@Injectable()
export class OutboxEnqueuer {
  private readonly logger = new Logger(OutboxEnqueuer.name);

  constructor(private readonly dispatcher: OutboxDispatcher) {}

  /**
   * @param tx 业务事务客户端（Prisma.TransactionClient）；不在事务里的场景直接传 PrismaService 亦可
   * @returns 事件 id 与订阅命中数（0 表示「业务发生但没人订阅」，可在事件流水里排查）
   */
  async enqueue(
    tx: Prisma.TransactionClient,
    input: OutboxEnqueueInput,
  ): Promise<{ eventId: string; deliveryCount: number }> {
    assertPayloadHasNoSensitiveKey(input.payload);

    const eventId = randomUUID();
    const occurredAt = input.occurredAt ?? new Date();
    const aggregateType = input.aggregateType ?? WEBHOOK_EVENT_AGGREGATE[input.eventType];

    const subscriptions = await tx.webhookSubscription.findMany({
      where: { status: 1 },
      select: { id: true, eventTypes: true },
    });
    const targets = subscriptions.filter(
      (item) => Array.isArray(item.eventTypes) && item.eventTypes.includes(input.eventType),
    );

    await tx.outboxEvent.create({
      data: {
        id: eventId,
        eventType: input.eventType,
        aggregateType,
        aggregateId: input.aggregateId,
        payload: input.payload as unknown as Prisma.InputJsonValue,
        occurredAt,
        deliveryCount: targets.length,
        deliveries:
          targets.length > 0
            ? {
                create: targets.map((target) => ({
                  subscriptionId: target.id,
                  status: 'PENDING',
                  nextRetryAt: occurredAt,
                })),
              }
            : undefined,
      },
    });

    // 事务提交通常在毫秒级完成；即便此刻还查不到新行，5s 轮询也会补上
    this.dispatcher.kick();
    this.logger.debug(
      `事件入队 ${input.eventType} ${eventId} → ${targets.length} 个订阅`,
    );

    return { eventId, deliveryCount: targets.length };
  }
}