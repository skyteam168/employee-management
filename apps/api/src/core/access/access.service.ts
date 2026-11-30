import { Injectable } from '@nestjs/common';
import type { DataScopeItem, RoleSummary } from '@em/shared';
import { AccessRepository } from './access.repository';
import type { AuthPrincipal, ResolvedScope } from '../context/auth-context';

interface CacheEntry {
  expiresAt: number;
  value: AuthPrincipal;
}

const CACHE_TTL_MS = 60_000;

/**
 * 权限聚合 + 数据范围展开（rule.md §4.3）。
 * 公式：多人多角色取并集；ALL > DEPT 子树 > SELF。
 * 结果短时缓存 60s，角色/授权变更时由调用方 invalidate。
 */
@Injectable()
export class AccessService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly repo: AccessRepository) {}

  async resolve(userId: string): Promise<AuthPrincipal | null> {
    const cached = this.cache.get(userId);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const user = await this.repo.findUserWithAccess(userId);
    if (!user) return null;

    const permissions = new Set<string>();
    const roles: RoleSummary[] = [];
    const dataScopes: DataScopeItem[] = [];
    const deptScopeIds = new Set<string>();
    let selfEmployeeId: string | null = null;
    let all = false;
    // M6-31：DEPT 范围未绑具体部门时，按账号关联员工的所属部门解析，
    // 让「车间登记员」这类角色一份预设服务全部车间（新增车间不用回来改角色）。
    let deptScopeUnbound = false;

    for (const userRole of user.userRoles) {
      const role = userRole.role;
      if (role.status !== 1 || role.deletedAt) continue;
      roles.push({
        id: role.id,
        code: role.code,
        nameZh: role.nameZh,
        nameVi: role.nameVi,
        nameEn: role.nameEn,
      });
      for (const rp of role.rolePermissions) permissions.add(rp.permission.code);
      for (const scope of role.dataScopes) {
        dataScopes.push({ scopeType: scope.scopeType, scopeId: scope.scopeId });
        if (scope.scopeType === 'ALL') all = true;
        if (scope.scopeType === 'DEPT') {
          if (scope.scopeId) deptScopeIds.add(scope.scopeId);
          else deptScopeUnbound = true;
        }
        if (scope.scopeType === 'SELF') selfEmployeeId = scope.scopeId ?? user.employeeId ?? null;
      }
    }

    // 未绑部门的 DEPT 范围：用账号所属员工的部门作范围根（子树展开交给 buildScope）；
    // 账号没关联员工时解析不出部门 → 范围为空，看不到员工数据（需去用户管理里关联员工）。
    if (deptScopeUnbound && user.employee?.deptId) deptScopeIds.add(user.employee.deptId);

    const scope = await this.buildScope(all, [...deptScopeIds], selfEmployeeId, user.employeeId);
    const principal: AuthPrincipal = {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      employeeId: user.employeeId,
      tokenVersion: user.tokenVersion,
      roles,
      permissions: [...permissions].sort(),
      dataScopes,
      scope,
      mustChangePassword: user.mustChangePassword,
    };

    this.cache.set(userId, { expiresAt: Date.now() + CACHE_TTL_MS, value: principal });
    return principal;
  }

  invalidate(userId?: string): void {
    if (userId) this.cache.delete(userId);
    else this.cache.clear();
  }

  private async buildScope(
    all: boolean,
    deptScopeIds: string[],
    selfEmployeeId: string | null,
    userEmployeeId: string | null,
  ): Promise<ResolvedScope> {
    if (all) return { all: true, deptIds: [], selfEmployeeId: null };

    const depts = await this.repo.findDeptsByIds(deptScopeIds);
    const descendants = await this.repo.findDescendantDeptIds(depts.map((d) => d.path));
    const deptIds = [...new Set(descendants.map((d) => d.id))];

    return {
      all: false,
      deptIds,
      selfEmployeeId: selfEmployeeId ?? userEmployeeId,
    };
  }
}