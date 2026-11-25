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
  IsBoolean,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** 任务编号：字母数字与 - _，2–32 位（形如 T-2026-0001） */
const TASK_CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TASK_STATUSES = ['DRAFT', 'PUBLISHED', 'CLOSED'] as const;
export const TASK_WINDOWS = ['ONGOING', 'NOT_STARTED', 'ENDED'] as const;
export const TARGET_TYPES = ['DEPT', 'POSITION', 'EMPLOYEE'] as const;

const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** 一条下发目标：targetType 决定必填的 id 字段（服务端再校验一次） */
export class ExamTaskTargetDto {
  @ApiProperty({ description: '目标类型', enum: TARGET_TYPES })
  @IsIn(TARGET_TYPES, { message: '目标类型只能是 DEPT / POSITION / EMPLOYEE' })
  targetType!: (typeof TARGET_TYPES)[number];

  @ApiPropertyOptional({ description: '部门/车间 id（targetType=DEPT）' })
  @IsOptional()
  @Matches(UUID, { message: '部门 id 不合法' })
  deptId?: string;

  @ApiPropertyOptional({ description: '岗位 id（targetType=POSITION）' })
  @IsOptional()
  @Matches(UUID, { message: '岗位 id 不合法' })
  positionId?: string;

  @ApiPropertyOptional({ description: '员工 id（targetType=EMPLOYEE）' })
  @IsOptional()
  @Matches(UUID, { message: '员工 id 不合法' })
  employeeId?: string;
}

/** 试算圈人：只传目标，不落库 */
export class PreviewExamTaskTargetsDto {
  @ApiProperty({ description: '下发目标列表', type: [ExamTaskTargetDto] })
  @IsArray()
  @ArrayMinSize(1, { message: '至少选择 1 个下发目标' })
  @ArrayMaxSize(200, { message: '单次最多 200 个目标' })
  @ValidateNested({ each: true })
  @Type(() => ExamTaskTargetDto)
  targets!: ExamTaskTargetDto[];
}

export class CreateExamTaskDto {
  @ApiProperty({ description: '任务编号（唯一，形如 T-2026-0001）', example: 'T-2026-0001' })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '任务编号不能为空' })
  @Matches(TASK_CODE, { message: '任务编号只能是 2–32 位字母、数字、- 或 _' })
  code!: string;

  @ApiProperty({ description: '试卷 id（必须已发布）' })
  @Matches(UUID, { message: '试卷 id 不合法' })
  paperId!: string;

  @ApiProperty({ description: '考试名称（中文，默认取试卷名）', maxLength: 200 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '中文名称不能为空' })
  @MaxLength(200)
  titleZh!: string;

  @ApiProperty({ description: '考试名称（越南语）', maxLength: 200 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '越南语名称不能为空' })
  @MaxLength(200)
  titleVi!: string;

  @ApiPropertyOptional({ description: '考试名称（英语）', maxLength: 200 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(200)
  titleEn?: string;

  @ApiPropertyOptional({ description: '备注', maxLength: 2000 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(2000)
  remark?: string;

  @ApiProperty({ description: '开始时间（ISO 8601）', example: '2026-11-26T00:00:00.000Z' })
  @IsISO8601({}, { message: '开始时间格式不合法' })
  startAt!: string;

  @ApiProperty({ description: '结束时间（ISO 8601，须晚于开始时间）', example: '2026-11-30T15:59:59.000Z' })
  @IsISO8601({}, { message: '结束时间格式不合法' })
  endAt!: string;

  @ApiProperty({ description: '作答次数上限 1–10（重考次数 = 上限 − 1）', example: 2 })
  @IsInt({ message: '作答次数上限须为整数' })
  @Min(1, { message: '作答次数上限至少 1' })
  @Max(10, { message: '作答次数上限最多 10' })
  maxAttempts!: number;

  @ApiPropertyOptional({ description: 'M3-07 防作弊：是否打乱题目顺序（默认开）', default: true })
  @IsOptional()
  @IsBoolean({ message: '题目乱序开关须为布尔值' })
  shuffleQuestions?: boolean;

  @ApiPropertyOptional({
    description: 'M3-07 防作弊：是否打乱选项顺序（仅单选 / 多选，默认开）',
    default: true,
  })
  @IsOptional()
  @IsBoolean({ message: '选项乱序开关须为布尔值' })
  shuffleOptions?: boolean;

  @ApiProperty({ description: '下发目标列表', type: [ExamTaskTargetDto] })
  @IsArray()
  @ArrayMinSize(1, { message: '至少选择 1 个下发目标' })
  @ArrayMaxSize(200, { message: '单次最多 200 个目标' })
  @ValidateNested({ each: true })
  @Type(() => ExamTaskTargetDto)
  targets!: ExamTaskTargetDto[];
}

export class UpdateExamTaskDto extends CreateExamTaskDto {
  @ApiProperty({ description: '乐观锁版本号', example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ExamTaskQueryDto {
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

  @ApiPropertyOptional({ description: '编号/中越英名称关键字' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @ApiPropertyOptional({ description: '状态', enum: TASK_STATUSES })
  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: (typeof TASK_STATUSES)[number];

  @ApiPropertyOptional({ description: '时间窗：进行中 / 待开始 / 已结束', enum: TASK_WINDOWS })
  @IsOptional()
  @IsIn(TASK_WINDOWS)
  window?: (typeof TASK_WINDOWS)[number];
}

export class ExamTaskVersionDto {
  @ApiProperty({ description: '乐观锁版本号', example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class ExamTaskParticipantQueryDto {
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

  @ApiPropertyOptional({ description: '工号/姓名/部门关键字' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  keyword?: string;
}