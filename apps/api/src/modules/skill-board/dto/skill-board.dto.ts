import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/**
 * 技能矩阵看板查询条件（M1-07）。
 * 一律是「数据范围内的进一步筛选」：不给 workshopId 时返回全部可见车间的行。
 */
export class SkillBoardQueryDto {
  @ApiPropertyOptional({ description: '只看某个车间（不在数据范围内的车间查不到数据）' })
  @IsOptional()
  @IsUUID()
  workshopId?: string;

  @ApiPropertyOptional({ description: '技能关键字（编码 / 中 / 越 / 英文名模糊匹配）' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  keyword?: string;

  @ApiPropertyOptional({ description: '技能分类，如「裁剪」「质量」' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;
}