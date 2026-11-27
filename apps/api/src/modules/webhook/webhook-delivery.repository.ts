import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface WebhookDeliveryFilter {
  status?: string;
  eventType?: string;
}

export interface OutboxEventFilter {
  eventType?: string;
  aggregateType?: string;
  aggregateId?: string;
}

const DELIVERY_SELECT = {
  id: true,
  eventId: true,
  subscriptionId: true,
  status: true,
  attemptCount: true,
  nextRetryAt: true,
  responseStatus: true,
  lastError: true,
  latencyMs: true,
  deliveredAt: true,
  createdAt: true,
  event: {
    select: { eventType: true, aggregateType: true, aggregateId: true, occurredAt: true },
  },
} satisfies Prisma.OutboxDeliverySelect;

export type WebhookDeliveryRow = Prisma.OutboxDeliveryGetPayload<{ select: typeof DELIVERY_SELECT }>;

const EVENT_SELECT = {
  id: true,
  eventType: true,
  aggregateType: true,
  aggregateId: true,
  deliveryCount: true,
  occurredAt: true,
  createdAt: true,
} satisfies Prisma.OutboxEventSelect;

export type OutboxEventRow = Prisma.OutboxEventGetPayload<{ select: typeof EVENT_SELECT }>;

@Injectable()
export class WebhookDeliveryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findDeliveryPage(
    subscriptionId: string,
    filter: WebhookDeliveryFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: WebhookDeliveryRow[]; total: number }> {
    const where: Prisma.OutboxDeliveryWhereInput = { subscriptionId };
    if (filter.status) where.status = filter.status;
    if (filter.eventType) where.event = { eventType: filter.eventType };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.outboxDelivery.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: DELIVERY_SELECT,
      }),
      this.prisma.outboxDelivery.count({ where }),
    ]);
    return { items, total };
  }

  findDeliveryById(id: string): Promise<{
    id: string;
    eventId: string;
    subscriptionId: string;
    status: string;
    attemptCount: number;
  } | null> {
    return this.prisma.outboxDelivery.findUnique({
      where: { id },
      select: { id: true, eventId: true, subscriptionId: true, status: true, attemptCount: true },
    });
  }

  /** 单条投递的完整视图（测试发送 / 重发后回显） */
  findDeliveryRow(id: string): Promise<WebhookDeliveryRow | null> {
    return this.prisma.outboxDelivery.findUnique({ where: { id }, select: DELIVERY_SELECT });
  }

  /** 重发前把状态与重试计数清零，让退避表从头开始（死信 attemptCount=5 不重置会立刻再判死信） */
  async resetForRetry(id: string): Promise<void> {
    await this.prisma.outboxDelivery.update({
      where: { id },
      data: {
        status: 'PENDING',
        attemptCount: 0,
        nextRetryAt: null,
        responseStatus: null,
        latencyMs: null,
        lastError: null,
        deliveredAt: null,
      },
    });
  }

  /** 事件流水（只读）：用于排查「业务发生但没人订阅」 */
  async findEventPage(
    filter: OutboxEventFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: OutboxEventRow[]; total: number }> {
    const where: Prisma.OutboxEventWhereInput = {};
    if (filter.eventType) where.eventType = filter.eventType;
    if (filter.aggregateType) where.aggregateType = filter.aggregateType;
    if (filter.aggregateId) where.aggregateId = filter.aggregateId;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.outboxEvent.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: EVENT_SELECT,
      }),
      this.prisma.outboxEvent.count({ where }),
    ]);
    return { items, total };
  }
}