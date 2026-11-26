import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 排名维度（M4-03）：车间 / 班组，非法值由 service 返回 4053 */
export const EMPLOYEE_RANKING_DIMENSIONS = ['workshop', 'team'] as const;

/** 导出 CSV 表头语言 */
export const EMPLOYEE_ANALYTICS_LANGS = ['zh-CN', 'vi-VN', 'en-US'] as const;

/**
 * 车间/班组排名查询（M4-03）。
 * 样本口径与 M4-01 / M4-02 一致：`exam_attempt.publishedAt` 落在区间内、`gradingStatus = GRADED`，
 * 同人同任务取最新一次；默认近 90 天、最长 366 天。
 */
export class EmployeeRankingQueryDto {
  @ApiPropertyOptional({ description: '发布时间起（YYYY-MM-DD，默认近 90 天）' })
  @IsOptional()
  @Matches(DATE, { message: '开始日期格式须为 YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ description: '发布时间止（YYYY-MM-DD，含当日）' })
  @IsOptional()
  @Matches(DATE, { message: '结束日期格式须为 YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({
    description: '排名维度：workshop（默认）/ team，非法值返回 4053',
    enum: EMPLOYEE_RANKING_DIMENSIONS,
  })
  @IsOptional()
  @IsString()
  dimension?: string;

  @ApiPropertyOptional({ description: '部门 id（子树语义，受数据范围约束；超出范围按无数据处理）' })
  @IsOptional()
  @Matches(UUID, { message: '部门 id 不合法' })
  deptId?: string;

  @ApiPropertyOptional({ description: '钻取用：dimension=team 时限定某个车间（应为车间 id）' })
  @IsOptional()
  @Matches(UUID, { message: '上级组织 id 不合法' })
  parentId?: string;

  @ApiPropertyOptional({
    description: '组织排名样本门槛（1–100 整数，默认 3）；非法值返回 4055，仅作用于车间/班组，个人榜不设门槛',
  })
  @IsOptional()
  @Type(() => Number)
  minSample?: number;
}

/** 个人成长曲线查询（M4-03）：必须指定员工，其余同排名筛选 */
export class EmployeeGrowthQueryDto {
  @ApiPropertyOptional({ description: '发布时间起（YYYY-MM-DD，默认近 90 天）' })
  @IsOptional()
  @Matches(DATE, { message: '开始日期格式须为 YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ description: '发布时间止（YYYY-MM-DD，含当日）' })
  @IsOptional()
  @Matches(DATE, { message: '结束日期格式须为 YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({ description: '员工 id（必填，超出数据范围返回 4054）' })
  @IsString({ message: '员工 id 必填' })
  @Matches(UUID, { message: '员工 id 不合法' })
  employeeId!: string;
}

/** 导出查询：在排名筛选基础上多一个界面语言（决定 CSV 表头） */
export class EmployeeRankingExportQueryDto extends EmployeeRankingQueryDto {
  @ApiPropertyOptional({ description: '界面语言（CSV 表头用），默认 zh-CN', enum: EMPLOYEE_ANALYTICS_LANGS })
  @IsOptional()
  @IsIn(EMPLOYEE_ANALYTICS_LANGS, { message: '语言只能是 zh-CN / vi-VN / en-US' })
  lang?: (typeof EMPLOYEE_ANALYTICS_LANGS)[number];
}