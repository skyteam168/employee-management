import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** YYYY-MM-DD，业务日期只到日精度（rule.md §8） */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const RECORD_STATUS = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'APPEALING'] as const;
export const REVIEW_DECISION = ['APPROVE', 'REJECT'] as const;
export const APPEAL_DECISION = ['MAINTAIN', 'ADJUST'] as const;

/** 名称/备注去首尾空白 */
const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** 分值保留两位小数 */
const toScore = ({ value }: { value: unknown }): unknown =>
  typeof value === 'number' || typeof value === 'string' ? Number(Number(value).toFixed(2)) : value;

/** 指标得分录入项 */
export class AppraisalScoreDto {
  @ApiProperty({ description: '模板指标 id' })
  @IsUUID()
  indicatorId!: string;

  @ApiProperty({ description: '指标得分（0～指标满分）', example: 28.5 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  score!: number;

  @ApiPropertyOptional({ description: '指标备注', maxLength: 255 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(255)
  remark?: string;
}

export class CreateAppraisalRecordDto {
  @ApiProperty({ description: '被考核人员工 id' })
  @IsUUID()
  employeeId!: string;

  @ApiProperty({ description: '考核模板 id（必须为启用状态）' })
  @IsUUID()
  templateId!: string;

  @ApiProperty({ example: '2026-11-01', description: '考核期间起（含）' })
  @IsString()
  @Matches(DATE_ONLY, { message: '考核期间起始日期格式应为 YYYY-MM-DD' })
  periodStart!: string;

  @ApiProperty({ example: '2026-11-30', description: '考核期间止（含）' })
  @IsString()
  @Matches(DATE_ONLY, { message: '考核期间截止日期格式应为 YYYY-MM-DD' })
  periodEnd!: string;

  @ApiProperty({ type: [AppraisalScoreDto], description: '各指标得分，必须覆盖模板全部指标' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AppraisalScoreDto)
  scores!: AppraisalScoreDto[];

  @ApiPropertyOptional({ description: '备注', maxLength: 1000 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(1000)
  remark?: string;

  @ApiPropertyOptional({ description: '保存后是否直接提交复核', default: false })
  @IsOptional()
  @IsBoolean()
  submit?: boolean;
}

/** 编辑：草稿或已驳回可改，字段整体覆盖（不是局部 PATCH 语义，前端总是提交完整表单） */
export class UpdateAppraisalRecordDto {
  @ApiProperty({ description: '被考核人员工 id' })
  @IsUUID()
  employeeId!: string;

  @ApiProperty({ description: '考核模板 id（必须为启用状态）' })
  @IsUUID()
  templateId!: string;

  @ApiProperty({ example: '2026-11-01' })
  @IsString()
  @Matches(DATE_ONLY, { message: '考核期间起始日期格式应为 YYYY-MM-DD' })
  periodStart!: string;

  @ApiProperty({ example: '2026-11-30' })
  @IsString()
  @Matches(DATE_ONLY, { message: '考核期间截止日期格式应为 YYYY-MM-DD' })
  periodEnd!: string;

  @ApiProperty({ type: [AppraisalScoreDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AppraisalScoreDto)
  scores!: AppraisalScoreDto[];

  @ApiPropertyOptional({ description: '备注', maxLength: 1000 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(1000)
  remark?: string;

  @ApiPropertyOptional({ description: '保存后是否直接提交复核', default: false })
  @IsOptional()
  @IsBoolean()
  submit?: boolean;

  @ApiProperty({ description: '乐观锁版本号' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class AppraisalRecordQueryDto {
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

  @ApiPropertyOptional({ description: '记录编号 / 员工工号姓名 / 模板名称 模糊检索' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  keyword?: string;

  @ApiPropertyOptional({ enum: RECORD_STATUS })
  @IsOptional()
  @IsIn(RECORD_STATUS)
  status?: (typeof RECORD_STATUS)[number];

  @ApiPropertyOptional({ description: '员工 id' })
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({ description: '部门 id（只能作为范围内的进一步筛选）' })
  @IsOptional()
  @IsUUID()
  deptId?: string;

  @ApiPropertyOptional({ description: '模板 id' })
  @IsOptional()
  @IsUUID()
  templateId?: string;

  @ApiPropertyOptional({ example: '2026-11-01', description: '考核期间起（含）' })
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '起始日期格式应为 YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: '考核期间止（含）' })
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '截止日期格式应为 YYYY-MM-DD' })
  to?: string;
}

/**
 * 员工列表「最近考核」批量查询（M2-05）。
 * 员工列表一页最多 100 条，这里上限 50 与前端按页取数保持一致。
 */
export class AppraisalLatestQueryDto {
  @ApiProperty({
    description: '员工 id 列表，逗号分隔，1～50 个',
    example: '3f2b9c1e-...,8a1d0f7b-...',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
      : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  employeeIds!: string[];
}

export class ReviewAppraisalRecordDto {
  @ApiProperty({ enum: REVIEW_DECISION, description: 'APPROVE 通过 / REJECT 驳回' })
  @IsIn(REVIEW_DECISION)
  decision!: (typeof REVIEW_DECISION)[number];

  @ApiPropertyOptional({ description: '复核意见 / 驳回原因', maxLength: 1000 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(1000)
  comment?: string;

  @ApiProperty({ description: '乐观锁版本号' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class AppealAppraisalRecordDto {
  @ApiProperty({ description: '申诉理由（至少 5 个字）', maxLength: 1000 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '申诉理由不能为空' })
  @MinLength(5, { message: '申诉理由至少 5 个字' })
  @MaxLength(1000)
  reason!: string;

  @ApiProperty({ description: '乐观锁版本号' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class ResolveAppealDto {
  @ApiProperty({ enum: APPEAL_DECISION, description: 'MAINTAIN 维持 / ADJUST 改判' })
  @IsIn(APPEAL_DECISION)
  decision!: (typeof APPEAL_DECISION)[number];

  @ApiPropertyOptional({ description: '处理意见', maxLength: 1000 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(1000)
  comment?: string;

  @ApiPropertyOptional({ description: '改判后的总分（ADJUST 必填，0～模板满分）' })
  @IsOptional()
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  adjustedScore?: number;

  @ApiProperty({ description: '乐观锁版本号' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

/** 提交复核 / 撤回申诉 / 删除：只需要版本号 */
export class AppraisalRecordVersionDto {
  @ApiProperty({ description: '乐观锁版本号' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}