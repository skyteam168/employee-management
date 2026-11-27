import { Module } from '@nestjs/common';
import { WebhookRepository } from './webhook.repository';
import { WebhookDeliveryRepository } from './webhook-delivery.repository';
import { WebhookService } from './webhook.service';

/**
 * Webhook 订阅管理（M5-06）：订阅 CRUD、密钥轮换、测试发送、投递日志与手动重发、事件流水。
 * 投递由 core/outbox 的 OutboxModule（@Global）负责，本模块只做管理端读写与审计。
 */
@Module({
  providers: [WebhookRepository, WebhookDeliveryRepository, WebhookService],
  exports: [WebhookService],
})
export class WebhookModule {}