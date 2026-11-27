import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ERRORS,
  WEBHOOK_DELIVERY_STATUSES,
  WEBHOOK_SUBSCRIBABLE_EVENT_TYPES,
  WEBHOOK_TEST_EVENT,
  type OutboxEventView,
  type WebhookDeliveryStatus,
  type WebhookDeliveryView,
  type WebhookSubscribableEventType,
  type WebhookSubscriptionView,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { AuditService } from '../../core/audit/audit.service';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service';
import { OutboxSecretService } from '../../core/outbox/outbox-secret.service';
import { WebhookRepository, type WebhookSubscriptionSafe } from './webhook.repository';
import {
  WebhookDeliveryRepository,
  type OutboxEventRow,
  type WebhookDeliveryRow,
} from './webhook-delivery.repository';
import type {
  CreateWebhookSubscriptionDto,
  OutboxEventQueryDto,
  UpdateWebhookSubscriptionDto,
  WebhookDeliveryQueryDto,
  WebhookSubscriptionQueryDto,
} from './dto/webhook.dto';

/** 本地联调允许的回调主机（生产只允许 https） */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** 新建 / 轮换时一次性返回明文密钥 */
export type WebhookSubscriptionIssued = WebhookSubscriptionView & { secret: string };

/**
 * Webhook 订阅管理（M5-06）。
 * 口径：
 * - 密钥明文只在「新建」与「轮换」的响应里出现一次，列表/详情/日志一律不含密文；
 * - DELETE 只把 status 置 0（保留投递历史），新事件不再扇出，在途投递继续；
 * - 测试发送与手动重发都同步投递一次并回显结果，失败仍按退避表继续自动重试。
 */
@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    private readonly repo: WebhookRepository,
    private readonly deliveries: WebhookDeliveryRepository,
    private readonly dispatcher: OutboxDispatcher,
    private readonly vault: OutboxSecretService,
    private readonly auditService: AuditService,
  ) {}

  async list(
    query: WebhookSubscriptionQueryDto,
  ): Promise<PagedResult<WebhookSubscriptionView>> {
    const { items, total } = await this.repo.findPage(
      { keyword: query.keyword, status: query.status, eventType: query.eventType },
      query.page,
      query.pageSize,
    );
    return { items: items.map((row) => this.toView(row)), total, page: query.page, pageSize: query.pageSize };
  }

  async detail(id: string): Promise<WebhookSubscriptionView> {
    const row = await this.requireSubscription(id);
    const stats = await this.repo.deliveryStats(id);
    return { ...this.toView(row), deliveryStats: stats };
  }

  async create(
    auth: RequestAuth,
    dto: CreateWebhookSubscriptionDto,
  ): Promise<WebhookSubscriptionIssued> {
    const url = this.assertCallbackUrl(dto.url);
    const issued = this.vault.generate();
    const cipher = this.vault.encrypt(issued);
    const last4 = this.vault.last4(issued);

    const created = await this.repo.create({
      name: dto.name.trim(),
      url,
      secretCipher: cipher,
      secretLast4: last4,
      eventTypes: dto.eventTypes as unknown as Prisma.InputJsonValue,
      status: dto.status ?? 1,
      description: dto.description?.trim() || null,
      createdBy: auth.userId ?? null,
    });

    await this.audit(auth, 'webhook.create', 'webhook_subscription', created.id, {
      name: created.name,
      url: created.url,
      eventTypes: dto.eventTypes,
      status: created.status,
      secretLast4: last4,
    });

    return { ...this.toView(created), secret: issued };
  }

  async update(
    auth: RequestAuth,
    id: string,
    dto: UpdateWebhookSubscriptionDto,
  ): Promise<WebhookSubscriptionView> {
    await this.requireSubscription(id);
    const data: Prisma.WebhookSubscriptionUncheckedUpdateInput = {};
    const changed: Record<string, unknown> = {};

    if (dto.name !== undefined) {
      data.name = dto.name.trim();
      changed.name = data.name;
    }
    if (dto.url !== undefined) {
      data.url = this.assertCallbackUrl(dto.url);
      changed.url = data.url;
    }
    if (dto.eventTypes !== undefined) {
      data.eventTypes = dto.eventTypes as unknown as Prisma.InputJsonValue;
      changed.eventTypes = dto.eventTypes;
    }
    if (dto.status !== undefined) {
      data.status = dto.status;
      changed.status = dto.status;
    }
    if (dto.description !== undefined) {
      data.description = dto.description.trim() || null;
      changed.description = data.description;
    }

    const updated = await this.repo.update(id, data);
    await this.audit(auth, 'webhook.update', 'webhook_subscription', id, changed);
    return this.toView(updated);
  }

  /** 逻辑停用：保留投递历史，只停后续扇出 */
  async disable(auth: RequestAuth, id: string): Promise<WebhookSubscriptionView> {
    const existing = await this.repo.findMeta(id);
    if (!existing) throw new BizException(ERRORS.WEBHOOK_NOT_FOUND, `webhook ${id} not found`);
    const updated = await this.repo.disable(id);
    await this.audit(auth, 'webhook.disable', 'webhook_subscription', id, {
      name: existing.name,
      previousStatus: existing.status,
    });
    return this.toView(updated);
  }

  /** 轮换签名密钥：旧密钥即刻失效，新明文只在此响应出现一次 */
  async rotateSigningKey(auth: RequestAuth, id: string): Promise<WebhookSubscriptionIssued> {
    const existing = await this.repo.findMeta(id);
    if (!existing) throw new BizException(ERRORS.WEBHOOK_NOT_FOUND, `webhook ${id} not found`);

    const issued = this.vault.generate();
    const updated = await this.repo.updateSigningKey(
      id,
      this.vault.encrypt(issued),
      this.vault.last4(issued),
    );

    await this.audit(auth, 'webhook.rotate_secret', 'webhook_subscription', id, {
      name: existing.name,
      secretLast4: updated.secretLast4,
    });

    return { ...this.toView(updated), secret: issued };
  }

  /** 测试发送：写一条 webhook.test 事件 + 该订阅的投递，同步投递一次并回显结果 */
  async sendTest(auth: RequestAuth, id: string): Promise<WebhookDeliveryView> {
    const existing = await this.repo.findMeta(id);
    if (!existing) throw new BizException(ERRORS.WEBHOOK_NOT_FOUND, `webhook ${id} not found`);

    const deliveryId = await this.repo.createTestDelivery(id, {
      message: 'Flyknit webhook test',
      subscriptionName: existing.name,
      triggeredBy: auth.username,
      sentAt: new Date().toISOString(),
    });

    const outcome = await this.dispatcher.deliverNow(deliveryId);
    const row = await this.deliveries.findDeliveryRow(deliveryId);
    if (!row) throw new BizException(ERRORS.WEBHOOK_NOT_FOUND, `delivery ${deliveryId} not found`);

    await this.audit(auth, 'webhook.test', 'outbox_delivery', deliveryId, {
      subscriptionId: id,
      eventType: WEBHOOK_TEST_EVENT,
      status: row.status,
      attemptCount: row.attemptCount,
      responseStatus: row.responseStatus,
      latencyMs: row.latencyMs,
      nextRetryAt: outcome?.nextRetryAt ?? null,
    });

    return this.toDeliveryView(row);
  }

  async listDeliveries(
    id: string,
    query: WebhookDeliveryQueryDto,
  ): Promise<PagedResult<WebhookDeliveryView>> {
    await this.requireSubscription(id);
    const { items, total } = await this.deliveries.findDeliveryPage(
      id,
      { status: query.status, eventType: query.eventType },
      query.page,
      query.pageSize,
    );
    return {
      items: items.map((row) => this.toDeliveryView(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** 手动重发：把重试计数清零后同步投递一次（仅 SUCCESS 以外可重发） */
  async retryDelivery(auth: RequestAuth, deliveryId: string): Promise<WebhookDeliveryView> {
    const delivery = await this.deliveries.findDeliveryById(deliveryId);
    if (!delivery) throw new BizException(ERRORS.WEBHOOK_NOT_FOUND, `delivery ${deliveryId} not found`);
    if (delivery.status === 'SUCCESS') {
      throw new BizException(
        ERRORS.WEBHOOK_DELIVERY_NOT_RETRYABLE,
        `delivery ${deliveryId} already succeeded`,
      );
    }

    await this.deliveries.resetForRetry(deliveryId);
    await this.dispatcher.deliverNow(deliveryId);

    const row = await this.deliveries.findDeliveryRow(deliveryId);
    if (!row) throw new BizException(ERRORS.WEBHOOK_NOT_FOUND, `delivery ${deliveryId} not found`);

    await this.audit(auth, 'webhook.retry', 'outbox_delivery', deliveryId, {
      subscriptionId: delivery.subscriptionId,
      eventId: delivery.eventId,
      previousStatus: delivery.status,
      status: row.status,
      attemptCount: row.attemptCount,
      responseStatus: row.responseStatus,
    });

    return this.toDeliveryView(row);
  }

  async listEvents(query: OutboxEventQueryDto): Promise<PagedResult<OutboxEventView>> {
    const { items, total } = await this.deliveries.findEventPage(
      {
        eventType: query.eventType,
        aggregateType: query.aggregateType,
        aggregateId: query.aggregateId,
      },
      query.page,
      query.pageSize,
    );
    return {
      items: items.map((row) => this.toEventView(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /* -------------------------------- 内部工具 -------------------------------- */

  private async requireSubscription(id: string): Promise<WebhookSubscriptionSafe> {
    const row = await this.repo.findById(id);
    if (!row) throw new BizException(ERRORS.WEBHOOK_NOT_FOUND, `webhook ${id} not found`);
    return row;
  }

  /** 只允许 https；http 仅限本机回环，避免把签名后的载荷明文发到内网 http */
  private assertCallbackUrl(raw: string): string {
    const url = raw.trim();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new BizException(ERRORS.WEBHOOK_URL_INVALID, `invalid url: ${url}`);
    }
    if (parsed.protocol === 'https:') return url;
    if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname)) return url;
    throw new BizException(ERRORS.WEBHOOK_URL_INVALID, `url must be https: ${url}`);
  }

  private readEventTypes(raw: Prisma.JsonValue): WebhookSubscribableEventType[] {
    if (!Array.isArray(raw)) return [];
    const allowed = WEBHOOK_SUBSCRIBABLE_EVENT_TYPES as readonly string[];
    return raw.filter(
      (item): item is WebhookSubscribableEventType =>
        typeof item === 'string' && allowed.includes(item),
    );
  }

  private toView(row: WebhookSubscriptionSafe): WebhookSubscriptionView {
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      secretLast4: row.secretLast4,
      eventTypes: this.readEventTypes(row.eventTypes),
      status: row.status,
      description: row.description,
      lastDeliveredAt: row.lastDeliveredAt?.toISOString() ?? null,
      lastFailedAt: row.lastFailedAt?.toISOString() ?? null,
      failureStreak: row.failureStreak,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDeliveryView(row: WebhookDeliveryRow): WebhookDeliveryView {
    const status = (WEBHOOK_DELIVERY_STATUSES as readonly string[]).includes(row.status)
      ? (row.status as WebhookDeliveryStatus)
      : 'PENDING';
    return {
      id: row.id,
      eventId: row.eventId,
      subscriptionId: row.subscriptionId,
      eventType: row.event.eventType,
      status,
      attemptCount: row.attemptCount,
      nextRetryAt: row.nextRetryAt?.toISOString() ?? null,
      responseStatus: row.responseStatus,
      lastError: row.lastError,
      latencyMs: row.latencyMs,
      deliveredAt: row.deliveredAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      aggregateType: row.event.aggregateType,
      aggregateId: row.event.aggregateId,
      eventOccurredAt: row.event.occurredAt?.toISOString() ?? null,
    };
  }

  private toEventView(row: OutboxEventRow): OutboxEventView {
    return {
      id: row.id,
      eventType: row.eventType,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      deliveryCount: row.deliveryCount,
      occurredAt: row.occurredAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private audit(
    auth: RequestAuth,
    action: string,
    targetType: string,
    targetId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditService.write({
      module: 'system',
      action,
      targetType,
      targetId,
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload: JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonValue,
    });
  }
}