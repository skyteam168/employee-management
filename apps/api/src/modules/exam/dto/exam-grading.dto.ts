import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 阅卷列表状态：待判分 / 判分完成待发布 / 已发布 */
export const GRADING_STATUS_FILTERS = ['PENDING', 'GRADED', 'PUBLISHED'] as const;

const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class ExamGradingQueryDto {
  @ApiProperty({ description: '考试任务 id（阅卷按任务进行）' })
  @Matches(UUID, { message: '考试任务 id 不合法' })
  taskId!: string;

  @ApiPropertyOptional({ description: '工号/姓名关键字' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(50)
  keyword?: string;

  @ApiPropertyOptional({ description: '判分状态', enum: GRADING_STATUS_FILTERS })
  @IsOptional()
  @IsIn(GRADING_STATUS_FILTERS)
  status?: (typeof GRADING_STATUS_FILTERS)[number];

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

/** 单题人工评分：分值 0..本题分值，评语选填（≤500 字） */
export class ExamGradingScoreItemDto {
  @ApiProperty({ description: '本卷题位 id（ExamPaperQuestion.id）' })
  @Matches(UUID, { message: '题位 id 不合法' })
  paperQuestionId!: string;

  @ApiProperty({ description: '本题得分（0 ≤ score ≤ 本题分值）' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '得分最多两位小数' })
  @Min(0, { message: '得分不能为负' })
  @Max(1000, { message: '得分超出范围' })
  score!: number;

  @ApiPropertyOptional({ description: '评语（选填，≤500 字）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500, { message: '评语最多 500 字' })
  comment?: string;
}

export class SaveExamGradingDto {
  @ApiProperty({ description: '本次评分（1–50 条）', type: [ExamGradingScoreItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: '至少提交 1 条评分' })
  @ArrayMaxSize(50, { message: '单次最多提交 50 条评分' })
  @ValidateNested({ each: true })
  @Type(() => ExamGradingScoreItemDto)
  items!: ExamGradingScoreItemDto[];
}

/** 发布成绩：taskId（按任务一键发布）与 attemptIds（勾选发布）二选一 */
export class ExamGradingPublishDto {
  @ApiPropertyOptional({ description: '按任务发布' })
  @IsOptional()
  @Matches(UUID, { message: '考试任务 id 不合法' })
  taskId?: string;

  @ApiPropertyOptional({ description: '按作答勾选发布（1–200 条）', type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: '至少勾选 1 份' })
  @ArrayMaxSize(200, { message: '单次最多发布 200 份' })
  @Matches(UUID, { each: true, message: '作答 id 不合法' })
  attemptIds?: string[];
}