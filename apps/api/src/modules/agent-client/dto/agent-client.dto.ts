import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import type { AgentScopeMode } from '@em/shared';

export class AgentClientQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: '1 启用 0 停用' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1])
  status?: number;
}

export class CreateAgentClientDto {
  @ApiProperty({ description: '客户端名称，如「HR 数据分析助手」', example: 'HR 数据分析助手' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ description: '用途说明' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional({ description: '归属用户 id（数据范围不得超过该用户）；缺省为当前登录用户' })
  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @ApiPropertyOptional({ description: '创建时一并授权的工具名（取自 MCP 工具清单）', type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  toolNames?: string[];

  @ApiPropertyOptional({
    description: '数据范围档位：INHERIT 同归属用户（默认）/ DEPT 指定部门子树 / SELF 仅本人',
    enum: ['INHERIT', 'DEPT', 'SELF'],
  })
  @IsOptional()
  @IsIn(['INHERIT', 'DEPT', 'SELF'])
  scopeMode?: AgentScopeMode;

  @ApiPropertyOptional({ description: 'DEPT 模式选中的部门 id（可多选，运行时会展开子树）', type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  scopeDeptIds?: string[];
}

export class UpdateAgentClientDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional({ description: '1 启用 0 停用（停用后该客户端所有调用一律拒绝）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1])
  status?: number;

  @ApiPropertyOptional({
    description: '数据范围档位：INHERIT / DEPT / SELF（不传则保持原值）',
    enum: ['INHERIT', 'DEPT', 'SELF'],
  })
  @IsOptional()
  @IsIn(['INHERIT', 'DEPT', 'SELF'])
  scopeMode?: AgentScopeMode;

  @ApiPropertyOptional({ description: 'DEPT 模式的部门 id（全量覆盖，不传则保持原值）', type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  scopeDeptIds?: string[];
}

export class AgentGrantItemDto {
  @ApiProperty({ description: '工具名（MCP 工具清单内的名字）', example: 'employee.search' })
  @IsString()
  @MaxLength(80)
  @Matches(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, { message: '工具名需为小写点分格式，如 employee.search' })
  toolName!: string;

  @ApiPropertyOptional({ description: 'READ / WRITE，缺省取工具默认值' })
  @IsOptional()
  @IsIn(['READ', 'WRITE'])
  mode?: 'READ' | 'WRITE';

  @ApiPropertyOptional({ description: '是否允许读取脱敏字段' })
  @IsOptional()
  @IsBoolean()
  allowSensitive?: boolean;

  @ApiPropertyOptional({ description: '写操作是否要求两步确认' })
  @IsOptional()
  @IsBoolean()
  requiresConfirmation?: boolean;
}

export class UpdateAgentGrantsDto {
  @ApiProperty({ description: '全量授权列表（未出现的工具视为未授权）', type: [AgentGrantItemDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AgentGrantItemDto)
  grants!: AgentGrantItemDto[];
}

export class AgentCallLogQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: '按工具名筛选' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  toolName?: string;

  @ApiPropertyOptional({ description: 'true 只看成功，false 只看失败' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  success?: boolean;
}