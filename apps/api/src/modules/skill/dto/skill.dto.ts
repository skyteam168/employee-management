import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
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

export class CreateSkillDto {
  @ApiProperty({ example: 'SK006' })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Z0-9_-]+$/, { message: '技能编码只能是大写字母、数字、下划线和短横线' })
  code!: string;

  @ApiProperty({ example: '模板制作' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameZh!: string;

  @ApiProperty({ example: 'Làm mẫu' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameVi!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @ApiPropertyOptional({ example: '裁剪' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;
}

export class UpdateSkillDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameZh?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameVi?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string | null;

  @ApiPropertyOptional({ description: '1 启用 0 停用' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  status?: number;
}

export class SkillLevelDto {
  @ApiProperty({ description: '等级 1–5', minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  level!: number;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  descZh!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  descVi!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  descEn?: string;
}

/** 等级定义整体保存：必须一次提交 5 条（1–5 级） */
export class SaveSkillLevelsDto {
  @ApiProperty({ type: [SkillLevelDto] })
  @IsArray()
  @ArrayMinSize(5)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => SkillLevelDto)
  levels!: SkillLevelDto[];
}

export class PositionSkillRowDto {
  @ApiProperty()
  @IsUUID()
  skillId!: string;

  @ApiProperty({ description: '应达等级 1–5', minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  requiredLevel!: number;
}

/** 岗位矩阵整体保存：只保留 items 里出现的技能，未出现即删除 */
export class SavePositionSkillsDto {
  @ApiProperty({ type: [PositionSkillRowDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PositionSkillRowDto)
  items!: PositionSkillRowDto[];
}

export class SkillQueryDto {
  @ApiPropertyOptional({ description: '编码/名称模糊搜索' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  keyword?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ description: '1 启用 0 停用，不传=全部' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  status?: number;
}