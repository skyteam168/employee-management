/**
 * Webhook 订阅管理接口（M5-06，rule.md §7.7：URL 只在本文件出现）。
 * 口径：密钥明文只在「新建」与「轮换」的响应里返回一次；DELETE 为逻辑停用，投递历史保留可查可重发。
 */
import type {
  OutboxEventView,
  WebhookDeliveryView,
  WebhookSubscriptionView,
} from '@em/shared';
import { http } from './http';

export type { OutboxEventView, WebhookDeliveryView, WebhookSubscriptionView };

/** 新建 / 轮换密钥后的响应：订阅视图 + 一次性明文密钥 */
export type WebhookSubscriptionIssued = WebhookSubscriptionView & { secret: string };

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface WebhookSubscriptionQuery {
  keyword?: string;
  status?: number;
  eventType?: string;
  page?: number;
  pageSize?: number;
}

export interface WebhookDeliveryQuery {
  status?: string;
  eventType?: string;
  page?: number;
  pageSize?: number;
}

export interface OutboxEventQuery {
  eventType?: string;
  aggregateType?: string;
  aggregateId?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateWebhookSubscriptionPayload {
  name: string;
  url: string;
  eventTypes: string[];
  status?: number;
  description?: string;
}

export interface UpdateWebhookSubscriptionPayload {
  name?: string;
  url?: string;
  eventTypes?: string[];
  status?: number;
  description?: string;
}

export const webhookApi = {
  list(params: WebhookSubscriptionQuery): Promise<PagedResult<WebhookSubscriptionView>> {
    return http.get<PagedResult<WebhookSubscriptionView>>('/system/webhooks', { params });
  },

  detail(id: string): Promise<WebhookSubscriptionView> {
    return http.get<WebhookSubscriptionView>(`/system/webhooks/${id}`);
  },

  create(payload: CreateWebhookSubscriptionPayload): Promise<WebhookSubscriptionIssued> {
    return http.post<WebhookSubscriptionIssued>('/system/webhooks', payload);
  },

  update(id: string, payload: UpdateWebhookSubscriptionPayload): Promise<WebhookSubscriptionView> {
    return http.patch<WebhookSubscriptionView>(`/system/webhooks/${id}`, payload);
  },

  /** 逻辑停用（status=0），历史投递保留 */
  disable(id: string): Promise<WebhookSubscriptionView> {
    return http.delete<WebhookSubscriptionView>(`/system/webhooks/${id}`);
  },

  rotateSecret(id: string): Promise<WebhookSubscriptionIssued> {
    return http.post<WebhookSubscriptionIssued>(`/system/webhooks/${id}/rotate-secret`);
  },

  /** 测试发送：同步投递一次并回显结果 */
  sendTest(id: string): Promise<WebhookDeliveryView> {
    return http.post<WebhookDeliveryView>(`/system/webhooks/${id}/test`);
  },

  deliveries(id: string, params: WebhookDeliveryQuery): Promise<PagedResult<WebhookDeliveryView>> {
    return http.get<PagedResult<WebhookDeliveryView>>(`/system/webhooks/${id}/deliveries`, { params });
  },

  retryDelivery(deliveryId: string): Promise<WebhookDeliveryView> {
    return http.post<WebhookDeliveryView>(`/system/webhook-deliveries/${deliveryId}/retry`);
  },

  events(params: OutboxEventQuery): Promise<PagedResult<OutboxEventView>> {
    return http.get<PagedResult<OutboxEventView>>('/system/outbox-events', { params });
  },
};