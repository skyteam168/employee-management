import { Injectable } from '@nestjs/common';
import type { ResolvedScope } from '../context/auth-context';

/** Prisma where 片段（避免在 Service 里手写 OR 树，rule.md §4.3） */
export interface EmployeeScopeFilter {
  OR?: Array<Record<string, unknown>>;
  id?: { in: string[] };
}

/**
 * 数据范围 → 查询条件。
 * 约定：前端传入的 deptId 只能作为「范围内的进一步筛选」，永远不能单独决定可见数据。
 */
@Injectable()
export class DataScopeService {
  /** 员工可见范围：任职部门在范围内，或本人（SELF） */
  employeeWhere(scope: ResolvedScope): EmployeeScopeFilter {
    if (scope.all) return {};
    const or: Array<Record<string, unknown>> = [];
    if (scope.deptIds.length > 0) or.push({ deptId: { in: scope.deptIds } });
    if (scope.selfEmployeeId) or.push({ id: scope.selfEmployeeId });
    if (or.length === 0) return { id: { in: [] } };
    return { OR: or };
  }

  /** 组织可见范围：ALL 返回 null 表示不加条件 */
  deptIdFilter(scope: ResolvedScope): { in: string[] } | null {
    if (scope.all) return null;
    return { in: scope.deptIds };
  }

  /** 判断某个组织是否在范围内（用于新增/编辑前的显式校验） */
  canAccessDept(scope: ResolvedScope, deptId: string): boolean {
    return scope.all || scope.deptIds.includes(deptId);
  }

  /** 判断某员工是否在范围内 */
  canAccessEmployee(scope: ResolvedScope, employeeId: string, employeeDeptId: string): boolean {
    if (scope.all) return true;
    if (scope.deptIds.includes(employeeDeptId)) return true;
    return scope.selfEmployeeId === employeeId;
  }
}