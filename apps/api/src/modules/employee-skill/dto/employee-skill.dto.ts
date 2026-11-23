import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** YYYY-MM-DD，子表日期列只到日精度 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** 员工技能评定：按「员工 + 技能」整体覆盖（同一个技能只保留一条） */
export class UpsertEmployeeSkillDto {
  @ApiProperty()
  @IsUUID()
  skillId!: string;

  @ApiProperty({ minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  level!: number;

  @ApiPropertyOptional({ example: '2026-11-20' })
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '评定日期格式应为 YYYY-MM-DD' })
  assessedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  remark?: string;
}

export class CreateCertificateDto {
  @ApiProperty({ example: '特种作业操作证（电工）' })
  @IsString()
  @MaxLength(160)
  certName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  certNo?: string;

  @ApiPropertyOptional({ example: '越南劳动荣军社会部' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  issuer?: string;

  @ApiPropertyOptional({ example: '2024-05-01' })
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '发证日期格式应为 YYYY-MM-DD' })
  issueDate?: string;

  @ApiPropertyOptional({ example: '2027-05-01' })
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '到期日期格式应为 YYYY-MM-DD' })
  expireDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  remark?: string;
}

export class UpdateCertificateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  certName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  certNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  issuer?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '发证日期格式应为 YYYY-MM-DD' })
  issueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DATE_ONLY, { message: '到期日期格式应为 YYYY-MM-DD' })
  expireDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  remark?: string;
}

/** 到期提醒筛选 */
export class CertificateExpiryQueryDto {
  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 365, description: '提醒窗口天数' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;

  @ApiPropertyOptional({ description: '部门进一步筛选（不能突破数据范围）' })
  @IsOptional()
  @IsUUID()
  deptId?: string;
}