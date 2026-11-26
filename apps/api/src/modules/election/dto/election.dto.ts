import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const ELECTION_STATUSES = ['DRAFT', 'SCREENING', 'OPEN', 'CLOSED', 'PUBLISHED'] as const;

/** 候选池筛选：all / true（通过）/ false（淘汰） */
export const ELECTION_ELIGIBLE_FILTERS = ['all', 'true', 'false'] as const;

/** 导出 CSV 表头语言 */
export const ELECTION_LANGS = ['zh-CN', 'vi-VN', 'en-US'] as const;

/** 批次列表查询 */
export class ElectionListQueryDto {
  @ApiPropertyOptional({ description: '页码（从 1 起）', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: '每页条数（1–100）', default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({ description: '评选年度' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;

  @ApiPropertyOptional({ description: '批次状态', enum: ELECTION_STATUSES })
  @IsOptional()
  @IsIn(ELECTION_STATUSES as unknown as string[])
  status?: string;

  @ApiPropertyOptional({ description: '关键字（批次编号 / 名称）' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  keyword?: string;
}

/** 新建 / 修改批次：资格基准日与评选范围决定候选池基数 */
export class ElectionCreateDto {
  @ApiProperty({ description: '批次名称（中）' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameZh!: string;

  @ApiProperty({ description: '批次名称（越）' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameVi!: string;

  @ApiPropertyOptional({ description: '批次名称（英）' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @ApiProperty({ description: '评选年度（2000–2100）' })
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @ApiProperty({ description: '资格基准日（YYYY-MM-DD）：四类门槛统一以该日为截止' })
  @Matches(DATE, { message: '资格基准日格式须为 YYYY-MM-DD' })
  baseDate!: string;

  @ApiPropertyOptional({ description: '评选范围部门 id（含子树），空 = 全厂' })
  @IsOptional()
  @IsUUID()
  scopeDeptId?: string | null;

  @ApiPropertyOptional({ description: '岗位范围（岗位 id 列表），空 = 不限岗位', type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  positionIds?: string[];

  @ApiPropertyOptional({ description: '备注' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remark?: string;

  @ApiPropertyOptional({
    description: '门槛规则（4 条，缺省用默认值：工龄 12 月 / 近 2 次考核 A·B / 考试均值 60% 通过率 80% / 岗位技能）',
    type: 'array',
    items: { type: 'object' },
  })
  @IsOptional()
  @IsArray()
  rules?: unknown[];
}

/** 修改批次：字段全可选，未传的保持原值 */
export class ElectionUpdateDto {
  @ApiPropertyOptional({ description: '批次名称（中）' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameZh?: string;

  @ApiPropertyOptional({ description: '批次名称（越）' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameVi?: string;

  @ApiPropertyOptional({ description: '批次名称（英）' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string | null;

  @ApiPropertyOptional({ description: '评选年度' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;

  @ApiPropertyOptional({ description: '资格基准日（YYYY-MM-DD）' })
  @IsOptional()
  @Matches(DATE, { message: '资格基准日格式须为 YYYY-MM-DD' })
  baseDate?: string;

  @ApiPropertyOptional({ description: '评选范围部门 id，null = 全厂' })
  @IsOptional()
  @IsUUID()
  scopeDeptId?: string | null;

  @ApiPropertyOptional({ description: '岗位范围（岗位 id 列表）', type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  positionIds?: string[];

  @ApiPropertyOptional({ description: '备注' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remark?: string | null;
}

/** 保存门槛规则（4 条整体覆盖） */
export class ElectionRulesDto {
  @ApiProperty({ description: '门槛规则数组：SENIORITY / APPRAISAL / EXAM / SKILL 各一条', type: 'array' })
  @IsArray()
  rules!: unknown[];
}

/** 候选池查询 */
export class CandidateQueryDto {
  @ApiPropertyOptional({ description: '页码（从 1 起）', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: '每页条数（1–200）', default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;

  @ApiPropertyOptional({ description: '关键字（工号 / 姓名）' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  keyword?: string;

  @ApiPropertyOptional({ description: '资格筛选：all 全部 / true 通过 / false 淘汰', enum: ELECTION_ELIGIBLE_FILTERS })
  @IsOptional()
  @IsIn(ELECTION_ELIGIBLE_FILTERS as unknown as string[])
  eligible?: string;

  @ApiPropertyOptional({ description: '按淘汰原因筛选（如 SENIORITY_NOT_ENOUGH）' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  reason?: string;
}

/** 导出查询 */
export class CandidateExportQueryDto {
  @ApiPropertyOptional({ description: '表头语言', enum: ELECTION_LANGS, default: 'zh-CN' })
  @IsOptional()
  @IsIn(ELECTION_LANGS as unknown as string[])
  lang?: string;
}