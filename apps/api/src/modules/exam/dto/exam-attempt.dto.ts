import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 管理端作答进度筛选状态（NOT_STARTED 为参与人未开考） */
export const ATTEMPT_PROGRESS_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'EXPIRED'] as const;

const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class StartExamAttemptDto {
  @ApiProperty({ description: '考试任务 id' })
  @Matches(UUID, { message: '考试任务 id 不合法' })
  taskId!: string;

  @ApiPropertyOptional({ description: '设备摘要（UA，最长 200 字，M3-07 防作弊用）', maxLength: 200 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(200)
  deviceInfo?: string;
}

/**
 * 单题答案：answerJson 为按题型约定的 JSON 文本（服务端解析后校验形状），
 * answeredAt 为**客户端作答时间**，服务端只在「新的晚于已存」时覆盖（断线补传乱序保护）。
 */
export class SaveAnswerItemDto {
  @ApiProperty({ description: '本卷题位 id（ExamPaperQuestion.id）' })
  @Matches(UUID, { message: '题位 id 不合法' })
  paperQuestionId!: string;

  @ApiProperty({
    description: '答案 JSON 文本：单选/判断 {"keys":["A"]}；多选 {"keys":["A","C"]}；填空 {"fills":["a","b"]}；简答 {"text":"..."}',
    maxLength: 6000,
  })
  @IsString()
  @IsNotEmpty({ message: '答案不能为空' })
  @MaxLength(6000)
  answerJson!: string;

  @ApiProperty({ description: '客户端作答时间（ISO 8601），用于冲突合并' })
  @IsISO8601({}, { message: '作答时间格式不合法' })
  answeredAt!: string;
}

export class SaveAnswersDto {
  @ApiProperty({ description: '本次保存的答案（1–20 条）', type: [SaveAnswerItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: '至少提交 1 条答案' })
  @ArrayMaxSize(20, { message: '单次最多保存 20 条答案' })
  @ValidateNested({ each: true })
  @Type(() => SaveAnswerItemDto)
  items!: SaveAnswerItemDto[];
}

export class SubmitExamAttemptDto {
  @ApiPropertyOptional({
    description: '交卷前最后一批未同步答案（先落库再交卷，≤20 条；超时提交时同样会落库后封存）',
    type: [SaveAnswerItemDto],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20, { message: '单次最多提交 20 条答案' })
  @ValidateNested({ each: true })
  @Type(() => SaveAnswerItemDto)
  items?: SaveAnswerItemDto[];
}

export class ExamAttemptProgressQueryDto {
  @ApiProperty({ description: '考试任务 id' })
  @Matches(UUID, { message: '考试任务 id 不合法' })
  taskId!: string;

  @ApiPropertyOptional({ description: '工号/姓名关键字' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(50)
  keyword?: string;

  @ApiPropertyOptional({ description: '作答状态', enum: ATTEMPT_PROGRESS_STATUSES })
  @IsOptional()
  @IsIn(ATTEMPT_PROGRESS_STATUSES)
  status?: (typeof ATTEMPT_PROGRESS_STATUSES)[number];

  @ApiPropertyOptional({ description: '页码，从 1 开始' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: '每页条数（1–100）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}