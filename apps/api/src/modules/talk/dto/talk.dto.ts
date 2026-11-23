import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** YYYY-MM-DD，业务日期只到日精度（rule.md §8） */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const SECRECY = ['NORMAL', 'INTERNAL', 'CONFIDENTIAL'] as const;
const PARTICIPANT_ROLE = ['TALKER', 'PARTICIPANT', 'RECORDER'] as const;

export class TalkQueryDto {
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

  @ApiPropertyOptional({ description: '员工 id' })
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({ description: '部门 id（与数据范围取交集）' })
  @IsOptional()
  @IsUUID()
  deptId?: string;

  @ApiPropertyOptional({ description: '谈话类型，取字典 talk_type 的 itemKey' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  type?: string;

  @ApiPropertyOptional({ enum: SECRECY })
  @IsOptional()
  @IsEnum(SECRECY)
  secrecy?: (typeof SECRECY)[number];

  @ApiPropertyOptional({ example: '2026-11-01', description: '谈话日期起（含）' })
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '起始日期格式应为 YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: '谈话日期止（含）' })
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '截止日期格式应为 YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({ description: '主题 / 员工工号姓名 模糊检索' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  keyword?: string;
}

export class TalkParticipantDto {
  @ApiProperty({ enum: PARTICIPANT_ROLE, default: 'PARTICIPANT' })
  @IsEnum(PARTICIPANT_ROLE)
  role!: (typeof PARTICIPANT_ROLE)[number];

  @ApiProperty({ example: '阮文雄' })
  @IsString()
  @MaxLength(64)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class CreateTalkDto {
  @ApiProperty({ description: '被谈话员工 id' })
  @IsUUID()
  employeeId!: string;

  @ApiProperty({ example: '2026-11-20' })
  @IsString()
  @Matches(DATE_ONLY, { message: '谈话日期格式应为 YYYY-MM-DD' })
  talkAt!: string;

  @ApiProperty({ example: 'ROUTINE', description: '字典 talk_type 的 itemKey' })
  @IsString()
  @MaxLength(30)
  type!: string;

  @ApiPropertyOptional({ enum: SECRECY, default: 'NORMAL' })
  @IsOptional()
  @IsEnum(SECRECY)
  secrecy?: (typeof SECRECY)[number];

  @ApiProperty({ example: '季度绩效沟通' })
  @IsString()
  @MaxLength(255)
  topic!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  content?: string;

  @ApiPropertyOptional({ description: '谈话人用户 id，缺省为当前登录账号' })
  @IsOptional()
  @IsUUID()
  talkerId?: string;

  @ApiPropertyOptional({ description: '谈话人姓名快照，缺省取当前登录账号显示名' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  talkerName?: string;

  @ApiPropertyOptional({ type: [TalkParticipantDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TalkParticipantDto)
  participants?: TalkParticipantDto[];
}

export class UpdateTalkDto extends CreateTalkDto {
  @ApiPropertyOptional({ description: '乐观锁版本号，编辑时必传' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}