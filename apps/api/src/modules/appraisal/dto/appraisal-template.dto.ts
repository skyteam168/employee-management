import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** 模板编号：字母数字与 - _，2–32 位（rule.md §5：业务唯一键可读） */
const TEMPLATE_CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;

/** 等级编码：字母数字，1–16 位 */
const LEVEL_CODE = /^[A-Za-z0-9]{1,16}$/;

const TEMPLATE_STATUS = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;

/** 名称去首尾空白，纯空白视为未填（DTO 层直接拦掉） */
const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** 金额/分值类输入保留两位小数，避免 0.1+0.2 这类浮点噪声写进库 */
const toScore = ({ value }: { value: unknown }): unknown =>
  typeof value === 'number' || typeof value === 'string' ? Number(Number(value).toFixed(2)) : value;

export class AppraisalIndicatorDto {
  @ApiProperty({ description: '指标名称（中文）', maxLength: 120 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '指标中文名称不能为空' })
  @MaxLength(120)
  nameZh!: string;

  @ApiProperty({ description: '指标名称（越南语）', maxLength: 120 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '指标越南语名称不能为空' })
  @MaxLength(120)
  nameVi!: string;

  @ApiPropertyOptional({ description: '指标名称（英语）', maxLength: 120 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @ApiProperty({ description: '权重百分比（0.01–100，同模板合计必须 100）', example: 30 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100)
  weight!: number;

  @ApiProperty({ description: '指标满分（> 0）', example: 30 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1000)
  maxScore!: number;

  @ApiPropertyOptional({ description: '排序，升序展示', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;

  @ApiPropertyOptional({ description: '指标说明', maxLength: 255 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(255)
  remark?: string;
}

export class AppraisalGradeDto {
  @ApiProperty({ description: '等级编码（A/B/C/D 或自定义，模板内唯一）', example: 'A' })
  @Transform(trimText)
  @IsString()
  @Matches(LEVEL_CODE, { message: '等级编码只能包含字母和数字，1–16 位' })
  level!: string;

  @ApiProperty({ description: '等级名称（中文）', maxLength: 64 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '等级中文名称不能为空' })
  @MaxLength(64)
  nameZh!: string;

  @ApiProperty({ description: '等级名称（越南语）', maxLength: 64 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '等级越南语名称不能为空' })
  @MaxLength(64)
  nameVi!: string;

  @ApiPropertyOptional({ description: '等级名称（英语）', maxLength: 64 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(64)
  nameEn?: string;

  @ApiProperty({ description: '评分区间下限（含）', example: 90 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  minScore!: number;

  @ApiProperty({ description: '评分区间上限（含）', example: 100 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1000)
  maxScore!: number;

  @ApiPropertyOptional({ description: '排序，升序展示', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;
}

export class CreateAppraisalTemplateDto {
  @ApiProperty({ description: '模板编号（唯一）', example: 'AP-2026-01' })
  @Transform(trimText)
  @IsString()
  @Matches(TEMPLATE_CODE, { message: '模板编号只能包含字母、数字、- 和 _，2–32 位' })
  code!: string;

  @ApiProperty({ description: '模板名称（中文）', maxLength: 120 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '模板中文名称不能为空' })
  @MaxLength(120)
  nameZh!: string;

  @ApiProperty({ description: '模板名称（越南语）', maxLength: 120 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '模板越南语名称不能为空' })
  @MaxLength(120)
  nameVi!: string;

  @ApiPropertyOptional({ description: '模板名称（英语）', maxLength: 120 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @ApiPropertyOptional({ description: '模板说明（中文）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  descZh?: string;

  @ApiPropertyOptional({ description: '模板说明（越南语）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  descVi?: string;

  @ApiPropertyOptional({ description: '模板说明（英语）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  descEn?: string;

  @ApiPropertyOptional({ description: '模板满分（评分区间必须覆盖 0～该值）', default: 100 })
  @IsOptional()
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(1000)
  maxScore?: number;

  @ApiPropertyOptional({ description: '状态，默认 DRAFT', enum: TEMPLATE_STATUS })
  @IsOptional()
  @IsIn(TEMPLATE_STATUS, { message: '状态只能是 DRAFT / ACTIVE / ARCHIVED' })
  status?: (typeof TEMPLATE_STATUS)[number];

  @ApiPropertyOptional({ description: '备注', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  remark?: string;

  @ApiProperty({ description: '指标明细（至少 1 条，权重合计必须 100）', type: [AppraisalIndicatorDto] })
  @IsArray()
  @ArrayMinSize(1, { message: '至少需要一条考核指标' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AppraisalIndicatorDto)
  indicators!: AppraisalIndicatorDto[];

  @ApiProperty({ description: '评分区间（至少 1 条，需连续覆盖 0～满分）', type: [AppraisalGradeDto] })
  @IsArray()
  @ArrayMinSize(1, { message: '至少需要一个评分区间' })
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AppraisalGradeDto)
  grades!: AppraisalGradeDto[];
}

/** 编辑：整体覆盖式更新，字段与新建一致，另带 version 做乐观锁 */
export class UpdateAppraisalTemplateDto extends CreateAppraisalTemplateDto {
  @ApiProperty({ description: '乐观锁版本号（取自详情）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class UpdateAppraisalTemplateStatusDto {
  @ApiProperty({ description: '目标状态', enum: TEMPLATE_STATUS })
  @IsIn(TEMPLATE_STATUS, { message: '状态只能是 DRAFT / ACTIVE / ARCHIVED' })
  status!: (typeof TEMPLATE_STATUS)[number];

  @ApiProperty({ description: '乐观锁版本号（取自详情）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class AppraisalTemplateQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({ description: '模板编号 / 名称关键字（中越英）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(64)
  keyword?: string;

  @ApiPropertyOptional({ description: '状态筛选', enum: TEMPLATE_STATUS })
  @IsOptional()
  @IsIn(TEMPLATE_STATUS, { message: '状态只能是 DRAFT / ACTIVE / ARCHIVED' })
  status?: (typeof TEMPLATE_STATUS)[number];
}
/** 删除：带 version 做乐观锁，避免两人同时改删 */
export class AppraisalTemplateDeleteQueryDto {
  @ApiProperty({ description: '乐观锁版本号（取自详情）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}
