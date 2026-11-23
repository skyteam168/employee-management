import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

/** 分页统一入参（rule.md §6）：page 从 1 开始，pageSize 默认 20、上限 200 */
export class PageQueryDto {
  @ApiPropertyOptional({ description: '页码，从 1 开始', default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page: number = 1;

  @ApiPropertyOptional({ description: '每页条数，上限 200', default: 20, maximum: 200 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  @IsOptional()
  pageSize: number = 20;

  @ApiPropertyOptional({ description: '关键字（工号/姓名）' })
  @IsString()
  @IsOptional()
  keyword?: string;
}