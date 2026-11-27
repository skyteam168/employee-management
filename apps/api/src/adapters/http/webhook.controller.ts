import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { WebhookService } from '../../modules/webhook/webhook.service';
import {
  CreateWebhookSubscriptionDto,
  OutboxEventQueryDto,
  UpdateWebhookSubscriptionDto,
  WebhookDeliveryQueryDto,
  WebhookSubscriptionQueryDto,
} from '../../modules/webhook/dto/webhook.dto';

/**
 * Webhook 订阅管理（M5-06），10 条接口。
 * 密钥明文只在「新建」与「轮换」的响应里返回一次，其余接口不含 secret / secretCipher；
 * DELETE 为逻辑停用（status=0），投递历史保留，可继续在日志里查与重发。
 */
@ApiTags('Webhook 订阅')
@ApiBearerAuth()
@Controller('system')
export class WebhookController {
  constructor(private readonly webhookService: WebhookService) {}

  @Get('webhooks')
  @RequirePermissions(PERM.WEBHOOK_READ)
  @ApiOperation({ summary: '订阅分页列表（不含密钥密文）' })
  list(@Query() query: WebhookSubscriptionQueryDto) {
    return this.webhookService.list(query);
  }

  @Post('webhooks')
  @RequirePermissions(PERM.WEBHOOK_MANAGE)
  @ApiOperation({ summary: '新建订阅（响应含 key 明文，仅此一次）' })
  create(@CurrentUser() auth: RequestAuth, @Body() dto: CreateWebhookSubscriptionDto) {
    return this.webhookService.create(auth, dto);
  }

  @Get('webhooks/:id')
  @RequirePermissions(PERM.WEBHOOK_READ)
  @ApiOperation({ summary: '订阅详情（含投递统计）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.webhookService.detail(id);
  }

  @Patch('webhooks/:id')
  @RequirePermissions(PERM.WEBHOOK_MANAGE)
  @ApiOperation({ summary: '编辑订阅（名称 / 地址 / 事件 / 状态 / 备注）' })
  update(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateWebhookSubscriptionDto,
  ) {
    return this.webhookService.update(auth, id, dto);
  }

  @Delete('webhooks/:id')
  @RequirePermissions(PERM.WEBHOOK_MANAGE)
  @ApiOperation({ summary: '逻辑停用订阅（status=0，保留投递历史）' })
  disable(@CurrentUser() auth: RequestAuth, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.webhookService.disable(auth, id);
  }

  @Post('webhooks/:id/rotate-secret')
  @RequirePermissions(PERM.WEBHOOK_MANAGE)
  @ApiOperation({ summary: '轮换签名密钥（响应含新 key 明文，仅此一次，旧密钥即刻失效）' })
  rotate(@CurrentUser() auth: RequestAuth, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.webhookService.rotateSigningKey(auth, id);
  }

  @Post('webhooks/:id/test')
  @RequirePermissions(PERM.WEBHOOK_MANAGE)
  @ApiOperation({ summary: '发送 webhook.test 事件并同步返回投递结果' })
  test(@CurrentUser() auth: RequestAuth, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.webhookService.sendTest(auth, id);
  }

  @Get('webhooks/:id/deliveries')
  @RequirePermissions(PERM.WEBHOOK_READ)
  @ApiOperation({ summary: '投递日志分页（状态 / 事件类型过滤）' })
  deliveries(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: WebhookDeliveryQueryDto,
  ) {
    return this.webhookService.listDeliveries(id, query);
  }

  @Post('webhook-deliveries/:id/retry')
  @RequirePermissions(PERM.WEBHOOK_MANAGE)
  @ApiOperation({ summary: '死信 / 失败手动重发并同步返回投递结果' })
  retry(@CurrentUser() auth: RequestAuth, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.webhookService.retryDelivery(auth, id);
  }

  @Get('outbox-events')
  @RequirePermissions(PERM.WEBHOOK_READ)
  @ApiOperation({ summary: '事件流水（只读，排查业务发生但无人订阅）' })
  events(@Query() query: OutboxEventQueryDto) {
    return this.webhookService.listEvents(query);
  }
}