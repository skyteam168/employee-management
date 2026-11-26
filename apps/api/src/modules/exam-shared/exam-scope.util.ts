import type { Prisma } from '@prisma/client';
import type { ResolvedScope } from '../../core/context/auth-context';

/**
 * 考试任务的可见范围（M3-04 起统一口径，M4-02 抽成公共函数）：
 * - 全厂范围：返回 null，调用方不加任务条件；
 * - 部门范围：任务目标命中本部门，或参与人当前所属部门在本账号可见组织内；
 * - 仅本人范围：本人是任务参与人；
 * - 没有任何可见组织：返回空集合（不泄露任何任务）。
 *
 * 统计、作答、阅卷三处必须同口径，否则同一账号在不同页面看到的任务集合会不一致。
 */
export function examTaskScopeWhere(scope: ResolvedScope): Prisma.ExamTaskWhereInput | null {
  if (scope.all) return null;
  const or: Prisma.ExamTaskWhereInput[] = [];
  if (scope.deptIds.length > 0) {
    or.push({ targets: { some: { targetType: 'DEPT', deptId: { in: scope.deptIds } } } });
    or.push({ participants: { some: { employee: { is: { deptId: { in: scope.deptIds } } } } } });
  }
  if (scope.selfEmployeeId) {
    or.push({ participants: { some: { employeeId: scope.selfEmployeeId } } });
  }
  if (or.length === 0) return { id: { in: [] } };
  return { OR: or };
}