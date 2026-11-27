import { Global, Module } from '@nestjs/common';
import { OutboxDispatcher } from './outbox-dispatcher.service';
import { OutboxEnqueuer } from './outbox-enqueuer.service';
import { OutboxSecretService } from './outbox-secret.service';

/**
 * Outbox 与 Webhook 投递的横切基础设施（M5-06）。
 * 各模块 repository 在既有事务里调 OutboxEnqueuer.enqueue，不跨模块引用别人的 Repository（rule.md §3.1-7）。
 */
@Global()
@Module({
  providers: [OutboxSecretService, OutboxDispatcher, OutboxEnqueuer],
  exports: [OutboxSecretService, OutboxDispatcher, OutboxEnqueuer],
})
export class OutboxModule {}