import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

const CONTRACT_STATUS = ['ACTIVE', 'EXPIRED', 'TERMINATED'] as const;

/** 教育经历（M1-01） */
export class CreateEducationDto {
  @ApiProperty({ example: 'Trường THPT Nguyễn Trãi' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  school!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  major?: string;

  @ApiPropertyOptional({ example: '高中' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  degree?: string;

  @ApiPropertyOptional({ example: '2018-09-01' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2021-06-30' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  graduated?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  remark?: string;
}

export class UpdateEducationDto extends PartialType(CreateEducationDto) {}

/** 合同 */
export class CreateContractDto {
  @ApiProperty({ example: 'HD-2026-0001' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  contractNo!: string;

  @ApiProperty({ example: '劳动合同' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  contractType!: string;

  @ApiProperty({ example: '2026-01-01' })
  @IsDateString()
  startDate!: string;

  @ApiPropertyOptional({ example: '2028-12-31' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ example: '2025-12-25' })
  @IsOptional()
  @IsDateString()
  signDate?: string;

  @ApiPropertyOptional({ enum: CONTRACT_STATUS, default: 'ACTIVE' })
  @IsOptional()
  @IsIn(CONTRACT_STATUS)
  status?: (typeof CONTRACT_STATUS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  remark?: string;
}

export class UpdateContractDto extends PartialType(CreateContractDto) {}

/** 厂内调动历史 */
export class CreateTransferDto {
  @ApiPropertyOptional({ description: '调出部门；留空表示新入职分配' })
  @IsOptional()
  @IsUUID()
  fromDeptId?: string;

  @ApiProperty({ description: '调入部门' })
  @IsUUID()
  toDeptId!: string;

  @ApiProperty({ example: '2026-03-01' })
  @IsDateString()
  transferDate!: string;

  @ApiPropertyOptional({ example: '产线调整' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  remark?: string;
}

export class UpdateTransferDto extends PartialType(CreateTransferDto) {}

/** 紧急联系人 */
export class CreateEmergencyDto {
  @ApiProperty({ example: 'Nguyễn Thị B' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  contactName!: string;

  @ApiPropertyOptional({ example: '配偶' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  relation?: string;

  @ApiPropertyOptional({ example: '0912345678' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string;
}

export class UpdateEmergencyDto extends PartialType(CreateEmergencyDto) {}