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
        if (scope.scopeType === 'DEPT' && scope.scopeId) deptScopeIds.add(scope.scopeId);
        if (scope.scopeType === 'SELF') selfEmployeeId = scope.scopeId ?? user.employeeId ?? null;
      }
    }

    const scope = await this.buildScope(all, [...deptScopeIds], selfEmployeeId, user.employeeId);
    const principal: AuthPrincipal = {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      employeeId: user.employeeId,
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