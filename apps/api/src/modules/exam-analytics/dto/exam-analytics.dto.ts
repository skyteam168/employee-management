import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 热力图对比维度（M4-02）：部门 / 考试任务 / 题型 / 难度 */
export const ANALYTICS_DIMENSIONS = ['dept', 'task', 'type', 'difficulty'] as const;

/**
 * 知识点掌握热力图查询（M4-02）。
 * 样本口径与 M4-01 一致：`exam_attempt.publishedAt` 落在区间内、`gradingStatus = GRADED`，
 * 同人同任务取最新一次；默认近 90 天、最长 366 天。
 */
export class ExamKnowledgeHeatmapQueryDto {
  @ApiPropertyOptional({ description: '发布时间起（YYYY-MM-DD，默认近 90 天）' })
  @IsOptional()
  @Matches(DATE, { message: '开始日期格式须为 YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ description: '发布时间止（YYYY-MM-DD，含当日）' })
  @IsOptional()
  @Matches(DATE, { message: '结束日期格式须为 YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({ description: '限定某场考试任务' })
  @IsOptional()
  @Matches(UUID, { message: '考试任务 id 不合法' })
  taskId?: string;

  @ApiPropertyOptional({ description: '部门/车间 id（子树语义，受数据范围约束）' })
  @IsOptional()
  @Matches(UUID, { message: '部门 id 不合法' })
  deptId?: string;

  @ApiPropertyOptional({ description: '岗位 id' })
  @IsOptional()
  @Matches(UUID, { message: '岗位 id 不合法' })
  positionId?: string;

  @ApiPropertyOptional({
    description: '对比维度：dept（默认）/ task / type / difficulty，非法值返回 4052',
    enum: ANALYTICS_DIMENSIONS,
  })
  @IsOptional()
  @IsString()
  dimension?: string;

  @ApiPropertyOptional({ description: '样本充足阈值（1–100，默认 3）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '样本阈值须为整数' })
  @Min(1, { message: '样本阈值不能小于 1' })
  @Max(100, { message: '样本阈值不能大于 100' })
  minSample?: number;
}