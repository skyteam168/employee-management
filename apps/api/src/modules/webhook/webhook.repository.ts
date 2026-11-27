import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { WEBHOOK_TEST_EVENT } from '@em/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface WebhookSubscriptionFilter {
  keyword?: string;
  status?: number;
  eventType?: string;
}

/**
 * 对外返回的订阅字段（务必不含 secretCipher）：
 * 密钥密文只在 OutboxDispatcher 内部为算签名时读取，管理端接口一律不 select。
 */
const SUBSCRIPTION_SELECT = {
  id: true,
  name: true,
  url: true,
  secretLast4: true,
  eventTypes: true,
  status: true,
  description: true,
  lastDeliveredAt: true,
  lastFailedAt: true,
  failureStreak: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.WebhookSubscriptionSelect;

export type WebhookSubscriptionSafe = Prisma.WebhookSubscriptionGetPayload<{
  select: typeof SUBSCRIPTION_SELECT;
}>;

export interface DeliveryStatusStats {
  pending: number;
  success: number;
  failed: number;
  dead: number;
}

@Injectable()
export class WebhookRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(
    filter: WebhookSubscriptionFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: WebhookSubscriptionSafe[]; total: number }> {
    const where: Prisma.WebhookSubscriptionWhereInput = {};
    if (typeof filter.status === 'number') where.status = filter.status;

    const keyword = filter.keyword?.trim();
    if (keyword) {
      where.OR = [{ name: { contains: keyword } }, { url: { contains: keyword } }];
    }

    // eventTypes 是 MySQL JSON 数组：Prisma 的 JSON 过滤在 MySQL 上不够稳，
    // 订阅表是系统级配置（量极小），先用 JSON_CONTAINS 取 id 再套 where。
    if (filter.eventType) {
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM webhook_subscription
        WHERE JSON_CONTAINS(eventTypes, JSON_QUOTE(${filter.eventType}))
      `;
      const ids = rows.map((row) => row.id);
      where.id = ids.length > 0 ? { in: ids } : { in: [''] };
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.webhookSubscription.findMany({
        where,
        orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: SUBSCRIPTION_SELECT,
      }),
      this.prisma.webhookSubscription.count({ where }),
    ]);
    return { items, total };
  }

  findById(id: string): Promise<WebhookSubscriptionSafe | null> {
    return this.prisma.webhookSubscription.findUnique({ where: { id }, select: SUBSCRIPTION_SELECT });
  }

  /** 仅用于判断存在性与当前状态（不取密文） */
  findMeta(id: string): Promise<{ id: string; name: string; status: number; url: string } | null> {
    return this.prisma.webhookSubscription.findUnique({
      where: { id },
      select: { id: true, name: true, status: true, url: true },
    });
  }

  create(data: Prisma.WebhookSubscriptionUncheckedCreateInput): Promise<WebhookSubscriptionSafe> {
    return this.prisma.webhookSubscription.create({ data, select: SUBSCRIPTION_SELECT });
  }

  update(id: string, data: Prisma.WebhookSubscriptionUncheckedUpdateInput): Promise<WebhookSubscriptionSafe> {
    return this.prisma.webhookSubscription.update({ where: { id }, data, select: SUBSCRIPTION_SELECT });
  }

  /** 逻辑停用：保留投递历史，只影响后续事件扇出 */
  async disable(id: string): Promise<WebhookSubscriptionSafe> {
    return this.prisma.webhookSubscription.update({
      where: { id },
      data: { status: 0 },
      select: SUBSCRIPTION_SELECT,
    });
  }

  /** 覆盖签名密钥密文（轮换后旧密钥即刻失效） */
  async updateSigningKey(id: string, cipher: string, last4: string): Promise<WebhookSubscriptionSafe> {
    return this.prisma.webhookSubscription.update({
      where: { id },
      data: { secretCipher: cipher, secretLast4: last4 },
      select: SUBSCRIPTION_SELECT,
    });
  }

  /** 详情页的投递统计（全量按状态计数） */
  async deliveryStats(subscriptionId: string): Promise<DeliveryStatusStats> {
    const grouped = await this.prisma.outboxDelivery.groupBy({
      by: ['status'],
      where: { subscriptionId },
      _count: { _all: true },
    });
    const stats: DeliveryStatusStats = { pending: 0, success: 0, failed: 0, dead: 0 };
    for (const row of grouped) {
      const count = row._count._all;
      if (row.status === 'SUCCESS') stats.success += count;
      else if (row.status === 'DEAD') stats.dead += count;
      else if (row.status === 'FAILED') stats.failed += count;
      // PENDING 与 SENDING 都算待投
      else stats.pending += count;
    }
    return stats;
  }

  /**
   * 测试发送：同事务写一条 webhook.test 事件 + 一条指向该订阅的投递，
   * 由调用方再同步投递一次并回传结果。不走事件扇出，避免误发给别的订阅。
   */
  createTestDelivery(
    subscriptionId: string,
    payload: Prisma.InputJsonValue,
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.outboxEvent.create({
        data: {
          eventType: WEBHOOK_TEST_EVENT,
          aggregateType: 'webhook_subscription',
          aggregateId: subscriptionId,
          payload,
          deliveryCount: 1,
        },
        select: { id: true },
      });
      const delivery = await tx.outboxDelivery.create({
        data: { eventId: event.id, subscriptionId },
        select: { id: true },
      });
      return delivery.id;
    });
  }
}