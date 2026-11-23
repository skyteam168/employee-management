import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** YYYY-MM-DD，业务日期只到日精度（rule.md §8） */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** 事项描述去首尾空白，纯空白视为未填（否则会出现“空白待办”推给人） */
const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const FOLLOW_UP_STATUS = ['PENDING', 'DONE'] as const;

/** 查询串里的 true/false 兼容 'true'/'1' 两种写法 */
const toBool = ({ value }: { value: unknown }): boolean | undefined => {
  if (value === undefined || value === '' || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  return value === 'true' || value === '1';
};

export class FollowUpQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({ description: '只查某条谈话记录下的待办' })
  @IsOptional()
  @IsUUID()
  talkId?: string;

  @ApiPropertyOptional({ description: '被谈话员工 id' })
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({ description: '责任人员工 id' })
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional({ enum: FOLLOW_UP_STATUS, description: 'PENDING 待办 / DONE 已完成' })
  @IsOptional()
  @IsEnum(FOLLOW_UP_STATUS)
  status?: 'PENDING' | 'DONE';

  @ApiPropertyOptional({ description: 'true 只看逾期（待办且已过截止日），false 只看未逾期' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  overdue?: boolean;

  @ApiPropertyOptional({ description: '截止日下限 YYYY-MM-DD' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'dueFrom must be YYYY-MM-DD' })
  dueFrom?: string;

  @ApiPropertyOptional({ description: '截止日上限 YYYY-MM-DD' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'dueTo must be YYYY-MM-DD' })
  dueTo?: string;

  @ApiPropertyOptional({ description: '关键字：事项 / 备注 / 责任人 / 谈话主题 / 员工' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  keyword?: string;
}

export class CreateFollowUpDto {
  @ApiProperty({ description: '事项描述', maxLength: 255 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'title must not be empty' })
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ description: '责任人员工 id（本厂员工，可空）' })
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @ApiProperty({ description: '截止日期 YYYY-MM-DD', example: '2026-12-05' })
  @Matches(DATE_ONLY, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate!: string;

  @ApiPropertyOptional({ enum: FOLLOW_UP_STATUS, default: 'PENDING' })
  @IsOptional()
  @IsEnum(FOLLOW_UP_STATUS)
  status?: 'PENDING' | 'DONE';

  @ApiPropertyOptional({ description: '备注', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remark?: string;
}

export class UpdateFollowUpDto {
  @ApiPropertyOptional({ description: '事项描述', maxLength: 255 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'title must not be empty' })
  @MaxLength(255)
  title?: string;

  @ApiPropertyOptional({ description: '责任人员工 id（传 null 表示清空）' })
  @IsOptional()
  @IsUUID()
  ownerId?: string | null;

  @ApiPropertyOptional({ description: '截止日期 YYYY-MM-DD' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;

  @ApiPropertyOptional({ enum: FOLLOW_UP_STATUS, description: 'DONE 记为完成，PENDING 撤销完成' })
  @IsOptional()
  @IsEnum(FOLLOW_UP_STATUS)
  status?: 'PENDING' | 'DONE';

  @ApiPropertyOptional({ description: '备注', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remark?: string;

  @ApiProperty({ description: '乐观锁版本号（从列表/详情取得）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}