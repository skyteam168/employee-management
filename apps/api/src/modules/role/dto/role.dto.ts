import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ScopeType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateRoleDto {
  @ApiProperty({ example: 'QC_INSPECTOR' })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Z0-9_]+$/, { message: '角色编码只能是大写字母、数字和下划线' })
  code!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  nameZh!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(140)
  nameVi!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nameEn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class UpdateRoleDto {
  /** 仅用于显式拒绝改编码：与当前编码相同则忽略，不同则 409。 */
  @ApiPropertyOptional({ description: '角色编码创建后不可修改' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Z0-9_]+$/, { message: '角色编码只能是大写字母、数字和下划线' })
  code?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nameZh?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(140)
  nameVi?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nameEn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional({ description: '1 启用 0 停用' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  status?: number;
}

export class DataScopeDto {
  @ApiProperty({ enum: ScopeType, description: 'ALL=全部 / DEPT=本部门及下级 / SELF=仅本人' })
  @IsEnum(ScopeType)
  scopeType!: ScopeType;

  @ApiPropertyOptional({ description: 'DEPT 时填组织 id；SELF 可空；ALL 必须为空' })
  @IsOptional()
  @IsUUID()
  scopeId?: string;
}

export class SetRolePermissionsDto {
  @ApiProperty({ type: [String], description: '权限码数组，覆盖式设置' })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  codes!: string[];
}

export class SetRoleDataScopesDto {
  @ApiProperty({ type: [DataScopeDto], description: '覆盖式设置数据范围，可多条（并集）' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DataScopeDto)
  scopes!: DataScopeDto[];
}