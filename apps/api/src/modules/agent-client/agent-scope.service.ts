import { Injectable, Logger } from '@nestjs/common';
import { ERRORS, type AgentScopeMode } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { AccessRepository } from '../../core/access/access.repository';
import type { AuthPrincipal, ResolvedScope } from '../../core/context/auth-context';

/** 无可见数据（交集为空 / 主体无员工档案） */
const EMPTY_SCOPE: ResolvedScope = { all: false, deptIds: [], selfEmployeeId: null };

export interface AgentScopeConfig {
  scopeMode: AgentScopeMode;
  scopeDeptIds: string[];
}

export interface DeptLabel {
  id: string;
  nameZh: string;
  nameVi: string;
}

/** agent_client.scopeDeptIds（Json）→ string[]，脏数据不影响鉴权与页面 */
export function readScopeDeptIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * Agent 数据范围（M5-03，rule.md §10.3）。
 *
 * 两件事：
 * ① `assertWithinOwner`：写库前校验——DEPT 模式选中的部门子树必须完整落在 owner 范围内（越界 9105）；
 * ② `resolve`：调用时把客户端配置收窄成 ResolvedScope，保证 Agent 可见数据 ⊆ owner 可见数据（ALL 永不外放）。
 *
 * 只在这一处收窄，工具层与业务 Service 拿到的仍是标准 `RequestAuth`，
 * 因此 DataScopeService / FieldMaskService / 审计零改动。
 */
@Injectable()
export class AgentScopeService {
  private readonly logger = new Logger(AgentScopeService.name);

  constructor(private readonly accessRepo: AccessRepository) {}

  /** 按客户端配置计算本次调用的数据范围 */
  async resolve(owner: AuthPrincipal, config: AgentScopeConfig): Promise<ResolvedScope> {
    switch (config.scopeMode) {
      case 'DEPT':
        return this.narrowToDepts(owner, config.scopeDeptIds);
      case 'SELF':
        return this.selfOnly(owner);
      default:
        return owner.scope;
    }
  }

  /**
   * 配置校验（新增 / 编辑客户端时调用）。
   * @throws BizException 9105 AGENT_SCOPE_DENIED
   */
  async assertWithinOwner(owner: AuthPrincipal, deptIds: string[]): Promise<void> {
    if (deptIds.length === 0) {
      throw new BizException(ERRORS.AGENT_SCOPE_DENIED, 'scopeDeptIds required for DEPT mode');
    }
    const { subtree, missing } = await this.expand(deptIds);
    if (missing.length > 0) {
      throw new BizException(ERRORS.AGENT_SCOPE_DENIED, `dept_not_found:${missing.join(',')}`);
    }
    if (owner.scope.all) return;
    const ownerDepts = new Set(owner.scope.deptIds);
    const denied = subtree.filter((id) => !ownerDepts.has(id));
    if (denied.length > 0) {
      this.logger.warn(
        `Agent 数据范围越权配置 ownerUserId=${owner.userId} deniedDepts=${denied.length}/${subtree.length}`,
      );
      throw new BizException(ERRORS.AGENT_SCOPE_DENIED, `dept_out_of_owner_scope:${denied.slice(0, 5).join(',')}`);
    }
  }

  /** 部门名称（列表列与编辑回显用；不存在或已删除的 id 直接跳过） */
  async labels(deptIds: string[]): Promise<DeptLabel[]> {
    if (deptIds.length === 0) return [];
    const rows = await this.accessRepo.findDeptLabels(deptIds);
    const order = new Map(deptIds.map((id, index) => [id, index]));
    return rows
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      .map((row) => ({ id: row.id, nameZh: row.nameZh, nameVi: row.nameVi }));
  }

  private selfOnly(owner: AuthPrincipal): ResolvedScope {
    if (!owner.employeeId) {
      this.logger.warn(`SELF 模式但主体无员工档案 userId=${owner.userId}，本次返回空范围`);
      return EMPTY_SCOPE;
    }
    return { all: false, deptIds: [], selfEmployeeId: owner.employeeId };
  }

  private async narrowToDepts(owner: AuthPrincipal, deptIds: string[]): Promise<ResolvedScope> {
    if (deptIds.length === 0) return EMPTY_SCOPE;
    const { subtree, missing } = await this.expand(deptIds);
    if (missing.length > 0) {
      // 配置的部门被删除：按不可见处理，不改写配置（保留管理员原意，便于恢复）
      this.logger.warn(`Agent 配置的部门已不存在 depts=${missing.join(',')}，按空范围处理`);
    }
    if (subtree.length === 0) return EMPTY_SCOPE;
    if (owner.scope.all) return { all: false, deptIds: subtree, selfEmployeeId: null };

    const ownerDepts = new Set(owner.scope.deptIds);
    const allowed = subtree.filter((id) => ownerDepts.has(id));
    // 交集为空 → 空结果集（不降级为 owner 全范围）
    if (allowed.length === 0) return EMPTY_SCOPE;
    // 口径②：DEPT 模式不给 owner 本人额外可见（selfEmployeeId 显式置空）
    return { all: false, deptIds: allowed, selfEmployeeId: null };
  }

  /** 展开部门子树（含自身）；返回缺失的根节点 id */
  private async expand(deptIds: string[]): Promise<{ subtree: string[]; missing: string[] }> {
    const ids = Array.from(new Set(deptIds));
    const roots = await this.accessRepo.findDeptsByIds(ids);
    const found = new Set(roots.map((root) => root.id));
    const missing = ids.filter((id) => !found.has(id));
    if (roots.length === 0) return { subtree: [], missing };
    const descendants = await this.accessRepo.findDescendantDeptIds(roots.map((root) => root.path));
    const subtree = Array.from(new Set([...found, ...descendants.map((dept) => dept.id)]));
    return { subtree, missing };
  }
}