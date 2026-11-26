import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** 五维权重（合计须 100，后端二次校验） */
export class ElectionWeightsDto {
  @ApiProperty({ description: '考核权重' })
  @IsInt()
  @Min(0)
  @Max(100)
  appraisal!: number;

  @ApiProperty({ description: '考试权重' })
  @IsInt()
  @Min(0)
  @Max(100)
  exam!: number;

  @ApiProperty({ description: '技能权重' })
  @IsInt()
  @Min(0)
  @Max(100)
  skill!: number;

  @ApiProperty({ description: '工龄权重' })
  @IsInt()
  @Min(0)
  @Max(100)
  seniority!: number;

  @ApiProperty({ description: '评议权重' })
  @IsInt()
  @Min(0)
  @Max(100)
  vote!: number;
}

/** 批次评分与任期配置 */
export class ElectionScoringConfigDto {
  @ApiProperty({ description: '五维权重（合计 100）', type: ElectionWeightsDto })
  @ValidateNested()
  @Type(() => ElectionWeightsDto)
  weights!: ElectionWeightsDto;

  @ApiProperty({ description: '工龄满分月数（1–600）' })
  @IsInt()
  @Min(1)
  @Max(600)
  targetSeniorityMonths!: number;

  @ApiProperty({ description: '名额模式：PER_TEAM 班组各取 / OVERALL 全批次前 N' })
  @IsIn(['PER_TEAM', 'OVERALL'])
  quotaMode!: 'PER_TEAM' | 'OVERALL';

  @ApiProperty({ description: '每组名额（1–20）' })
  @IsInt()
  @Min(1)
  @Max(20)
  quotaPerTeam!: number;

  @ApiProperty({ description: '全批次名额（1–100，OVERALL 模式生效）' })
  @IsInt()
  @Min(1)
  @Max(100)
  quotaOverall!: number;

  @ApiProperty({ description: '投票窗口天数（1–60）' })
  @IsInt()
  @Min(1)
  @Max(60)
  voteDays!: number;

  @ApiProperty({ description: '公示天数（1–30）' })
  @IsInt()
  @Min(1)
  @Max(30)
  publishDays!: number;

  @ApiProperty({ description: '任期月数（6–36）' })
  @IsInt()
  @Min(6)
  @Max(36)
  termMonths!: number;

  @ApiProperty({ description: '最多连任届数（1–10）' })
  @IsInt()
  @Min(1)
  @Max(10)
  maxTerms!: number;
}

/** 提交 / 修改投票 */
export class ElectionVoteDto {
  @ApiProperty({ description: '候选人员工 id' })
  @IsUUID()
  candidateEmployeeId!: string;

  @ApiProperty({ description: 'APPROVE 赞成 / REJECT 反对 / ABSTAIN 弃权' })
  @IsIn(['APPROVE', 'REJECT', 'ABSTAIN'])
  choice!: 'APPROVE' | 'REJECT' | 'ABSTAIN';

  @ApiPropertyOptional({ description: '备注（≤200 字）' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  comment?: string;
}

/** 发布公示 */
export class ElectionPublishDto {
  @ApiPropertyOptional({ description: '公示天数（覆盖批次配置，1–30）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  publishDays?: number;
}

/** 任期列表查询 */
export class ElectionTermQueryDto {
  @ApiPropertyOptional({ description: '状态：ACTIVE / EXPIRED / TERMINATED' })
  @IsOptional()
  @IsIn(['ACTIVE', 'EXPIRED', 'TERMINATED'])
  status?: 'ACTIVE' | 'EXPIRED' | 'TERMINATED';

  @ApiPropertyOptional({ description: '任期起始年份（2000–2100）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;

  @ApiPropertyOptional({ description: '员工 id' })
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({ description: '页码，默认 1' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: '每页条数，默认 20，最大 100' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

/** 提前终止任期 */
export class ElectionTerminateDto {
  @ApiProperty({ description: '终止原因（5–200 字）' })
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  reason!: string;
}

/** 提交公示异议 */
export class ElectionObjectionDto {
  @ApiProperty({ description: '被异议的候选人员工 id' })
  @IsUUID()
  candidateEmployeeId!: string;

  @ApiProperty({ description: '异议理由（10–500 字）' })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;
}

/** 处理公示异议 */
export class ElectionObjectionHandleDto {
  @ApiProperty({ description: 'ACCEPTED 成立 / REJECTED 不成立' })
  @IsIn(['ACCEPTED', 'REJECTED'])
  status!: 'ACCEPTED' | 'REJECTED';

  @ApiProperty({ description: '处理说明（5–500 字）' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  note!: string;
}