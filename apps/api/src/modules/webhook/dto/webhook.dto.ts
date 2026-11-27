import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  WEBHOOK_DELIVERY_STATUSES,
  WEBHOOK_SUBSCRIBABLE_EVENT_TYPES,
} from '@em/shared';
import { PageQueryDto } from '../../../common/dto/page-query.dto';

/** class-validator 的 @IsIn 需要可枚举的字面量数组 */
const EVENT_TYPE_VALUES: string[] = [...WEBHOOK_SUBSCRIBABLE_EVENT_TYPES];
const DELIVERY_STATUS_VALUES: string[] = [...WEBHOOK_DELIVERY_STATUSES];

/** 订阅列表：关键字（名称/URL）、启停、事件类型 */
export class WebhookSubscriptionQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: '1 启用 / 0 停用', enum: [0, 1] })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1])
  status?: number;

  @ApiPropertyOptional({ description: '按订阅事件类型过滤', enum: EVENT_TYPE_VALUES })
  @IsOptional()
  @IsString()
  @IsIn(EVENT_TYPE_VALUES)
  eventType?: string;
}

export class CreateWebhookSubscriptionDto {
  @ApiProperty({ description: '订阅名称', example: 'MES 生产事件转发' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({
    description: '回调地址：https，本地联调允许 http://127.0.0.1 / localhost / [::1]',
    example: 'https://mes.example.com/hooks/flyknit',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(512)
  url!: string;

  @ApiProperty({
    description: '订阅的事件类型（四类业务事件 + 测试事件）',
    enum: EVENT_TYPE_VALUES,
    isArray: true,
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsString({ each: true })
  @IsIn(EVENT_TYPE_VALUES, { each: true })
  eventTypes!: string[];

  @ApiPropertyOptional({ description: '1 启用（默认）/ 0 停用', enum: [0, 1] })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1])
  status?: number;

  @ApiPropertyOptional({ description: '备注' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class UpdateWebhookSubscriptionDto {
  @ApiPropertyOptional({ description: '订阅名称' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ description: '回调地址' })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(512)
  url?: string;

  @ApiPropertyOptional({ description: '订阅的事件类型', enum: EVENT_TYPE_VALUES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsString({ each: true })
  @IsIn(EVENT_TYPE_VALUES, { each: true })
  eventTypes?: string[];

  @ApiPropertyOptional({ description: '1 启用 / 0 停用', enum: [0, 1] })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1])
  status?: number;

  @ApiPropertyOptional({ description: '备注' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

/** 投递日志分页：按状态、事件类型过滤 */
export class WebhookDeliveryQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: '投递状态', enum: DELIVERY_STATUS_VALUES })
  @IsOptional()
  @IsString()
  @IsIn(DELIVERY_STATUS_VALUES)
  status?: string;

  @ApiPropertyOptional({ description: '事件类型', enum: EVENT_TYPE_VALUES })
  @IsOptional()
  @IsString()
  @IsIn(EVENT_TYPE_VALUES)
  eventType?: string;
}

/** 事件流水分页：排查「业务发生但没人订阅」 */
export class OutboxEventQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: '事件类型', enum: EVENT_TYPE_VALUES })
  @IsOptional()
  @IsString()
  @IsIn(EVENT_TYPE_VALUES)
  eventType?: string;

  @ApiPropertyOptional({ description: '聚合类型，如 exam_attempt' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  aggregateType?: string;

  @ApiPropertyOptional({ description: '聚合 id（业务单据 id）' })
  @IsOptional()
  @IsString()
  @MaxLength(36)
  aggregateId?: string;
}