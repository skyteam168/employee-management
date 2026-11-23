import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DeptType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateDeptDto {
  @ApiPropertyOptional({ description: '上级组织 id，为空表示根节点' })
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiProperty({ description: '组织编码，全局唯一', example: 'WS03' })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: '编码只能包含字母、数字、下划线和横线' })
  code!: string;

  @ApiProperty({ description: '中文名称' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameZh!: string;

  @ApiProperty({ description: '越南语名称' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameVi!: string;

  @ApiPropertyOptional({ description: '英文名称' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @ApiProperty({ description: '组织类型', enum: DeptType })
  @IsEnum(DeptType)
  type!: DeptType;

  @ApiPropertyOptional({ description: '排序号，越小越前', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ description: '负责人（员工 id）' })
  @IsOptional()
  @IsUUID()
  leaderEmployeeId?: string;

  @ApiPropertyOptional({ description: '状态：1 启用 0 停用', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  status?: number;
}

export class UpdateDeptDto {
  @ApiPropertyOptional({ description: '上级组织 id（变更会级联重算子树路径）' })
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameZh?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameVi?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @ApiPropertyOptional({ enum: DeptType })
  @IsOptional()
  @IsEnum(DeptType)
  type?: DeptType;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  leaderEmployeeId?: string;

  @ApiPropertyOptional({ description: '1 启用 0 停用' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  status?: number;

  @ApiPropertyOptional({ description: '是否清除负责人' })
  @IsOptional()
  @IsBoolean()
  clearLeader?: boolean;
}