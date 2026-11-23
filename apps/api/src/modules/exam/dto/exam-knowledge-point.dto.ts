import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** 知识点编号：字母数字与 - _，2–32 位（与题目编号同规则） */
const KP_CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;

/** 名称去首尾空白，纯空白视为未填 */
const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** 查询串里的布尔值：true/false、1/0 都接受 */
const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === true || value === false) return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
};

/** 排序号：缺省由服务端按顺序补 */
const toInt = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && value.trim() !== '' ? Number(value) : value;

export class CreateKnowledgePointDto {
  @ApiProperty({ description: '知识点编号（全厂唯一，形如 KP-2026-001）', example: 'KP-2026-001' })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '知识点编号不能为空' })
  @Matches(KP_CODE, { message: '知识点编号只能是 2–32 位字母、数字、- 或 _' })
  code!: string;

  @ApiProperty({ description: '知识点名称（中文）', maxLength: 100 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '知识点中文名称不能为空' })
  @MaxLength(100)
  nameZh!: string;

  @ApiProperty({ description: '知识点名称（越南语）', maxLength: 100 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '知识点越南语名称不能为空' })
  @MaxLength(100)
  nameVi!: string;

  @ApiPropertyOptional({ description: '知识点名称（英语，选填）', maxLength: 100 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  nameEn?: string;

  @ApiPropertyOptional({ description: '说明（选填）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ description: '是否启用，默认启用', default: true })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ description: '排序号，缺省排到末尾', default: 0 })
  @IsOptional()
  @Transform(toInt)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;
}

/** 编辑：字段与新建一致，另带 version 做乐观锁 */
export class UpdateKnowledgePointDto extends CreateKnowledgePointDto {
  @ApiProperty({ description: '乐观锁版本号（取自列表）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class KnowledgePointQueryDto {
  @ApiPropertyOptional({ description: '编号 / 名称关键字（中越英）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(64)
  keyword?: string;

  @ApiPropertyOptional({ description: '只看启用（true）/ 只看停用（false），不传返回全部' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  enabled?: boolean;
}

export class DeleteKnowledgePointQueryDto {
  @ApiProperty({ description: '乐观锁版本号（取自列表）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}