import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const RESULT_GRANULARITIES = ['day', 'week'] as const;
export const RESULT_LANGS = ['zh-CN', 'vi-VN', 'en-US'] as const;

/**
 * 成绩统计查询（M4-01）。
 * 时间区间按 `exam_attempt.publishedAt`（成绩发布时间）截取，默认近 90 天。
 */
export class ExamResultQueryDto {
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

  @ApiPropertyOptional({ description: '趋势粒度；不传时按区间长度自动判定', enum: RESULT_GRANULARITIES })
  @IsOptional()
  @IsIn(RESULT_GRANULARITIES, { message: '趋势粒度只能是 day / week' })
  granularity?: (typeof RESULT_GRANULARITIES)[number];
}

/** 导出查询：在统计筛选基础上多一个界面语言（决定 CSV 表头） */
export class ExamResultExportQueryDto extends ExamResultQueryDto {
  @ApiPropertyOptional({ description: '界面语言（CSV 表头用），默认 zh-CN', enum: RESULT_LANGS })
  @IsOptional()
  @IsIn(RESULT_LANGS, { message: '语言只能是 zh-CN / vi-VN / en-US' })
  lang?: (typeof RESULT_LANGS)[number];
}