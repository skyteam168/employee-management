import { Injectable } from '@nestjs/common';
import { DeptType, EmploymentStatus, type Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { DataScopeService } from '../core/data-scope/data-scope.service';
import type { ResolvedScope } from '../core/context/auth-context';

/**
 * M6-22（⑪ 0 命中上下文）：当前调用方能看到的员工数与车间清单。
 *
 * 为什么需要：`total: 0` 有两种完全不同的原因 —— 「系统里真没有」与「有，但超出你的数据范围」，
 * 不给出范围信息 Agent 只能反复换关键词重试。
 *
 * 口径（领导 2026-11-30 确认，Q4）：
 * - visibleEmployees 只统计 `PROBATION + ACTIVE`（与业务「在职人数」一致，不含停职/离职）；
 * - visibleWorkshops 取范围内 `DeptType.WORKSHOP` 且未删除、启用的部门中文名，最多 10 个；
 * - 两者都按主体数据范围裁剪（`DataScopeService.employeeWhere`），SELF 范围下只能是 1 人。
 *
 * 性能：只在 0 命中时调用，并按「范围指纹」缓存 60 秒，避免同一会话反复 0 命中时重复查库。
 */
export interface McpDataScopeSummary {
  /** 范围内的在职（试用 + 在职）员工数 */
  visibleEmployees: number;
  /** 范围内可见的车间名（最多 10 个） */
  visibleWorkshops: string[];
  /** 车间是否被截断（超过 10 个） */
  workshopsTruncated: boolean;
  /** 可见人数的统计口径，显式回传避免 Agent 猜 */
  employeeStatusScope: string[];
}

const CACHE_TTL_MS = 60_000;
const MAX_WORKSHOPS = 10;

/** 与业务「在职人数」一致：试用 + 在职 */
const VISIBLE_STATUSES: EmploymentStatus[] = [EmploymentStatus.PROBATION, EmploymentStatus.ACTIVE];

interface CacheEntry {
  expiresAt: number;
  value: McpDataScopeSummary;
}

@Injectable()
export class McpScopeSummaryService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly dataScope: DataScopeService,
  ) {}

  /** 计算（或取缓存）当前主体的数据范围摘要 */
  async summarize(scope: ResolvedScope): Promise<McpDataScopeSummary> {
    const key = this.fingerprint(scope);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const employeeWhere = this.dataScope.employeeWhere(scope) as Prisma.EmployeeWhereInput;
    // 口径：只算未删除的在职（试用 + 在职）——软删除员工不能算进「你当前可见 N 人」
    const visibleEmployees = await this.prisma.employee.count({
      where: {
        AND: [{ deletedAt: null }, { employmentStatus: { in: VISIBLE_STATUSES } }, employeeWhere],
      },
    });

    // 组织可见范围：ALL 时不限部门，否则限定在范围部门内
    const deptFilter = this.dataScope.deptIdFilter(scope);
    const workshops = await this.prisma.dept.findMany({
      where: {
        type: DeptType.WORKSHOP,
        status: 1,
        deletedAt: null,
        ...(deptFilter ? { id: deptFilter } : {}),
      },
      select: { nameZh: true },
      orderBy: [{ sortOrder: 'asc' }, { nameZh: 'asc' }],
      take: MAX_WORKSHOPS + 1,
    });

    const value: McpDataScopeSummary = {
      visibleEmployees,
      visibleWorkshops: workshops.slice(0, MAX_WORKSHOPS).map((row) => row.nameZh),
      workshopsTruncated: workshops.length > MAX_WORKSHOPS,
      employeeStatusScope: [...VISIBLE_STATUSES],
    };

    this.cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
    return value;
  }

  /** 缓存键：范围变了就必须重算（同一账号切换数据范围也不能命中旧值） */
  private fingerprint(scope: ResolvedScope): string {
    return [
      scope.all ? 'all' : 'scoped',
      [...scope.deptIds].sort().join(','),
      scope.selfEmployeeId ?? '-',
    ].join('|');
  }
}