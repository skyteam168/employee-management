import { Injectable } from '@nestjs/common';
import { ERRORS, hasPermission } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { AuditService } from '../../core/audit/audit.service';
import { AccessService } from '../../core/access/access.service';
import { PERM } from '../../core/permissions';
import type { RequestAuth } from '../../core/context/auth-context';
import { RoleRepository } from './role.repository';
import type {
  CreateRoleDto,
  SetRoleDataScopesDto,
  SetRolePermissionsDto,
  UpdateRoleDto,
} from './dto/role.dto';

/**
 * 角色与授权用例（M0-14）。系统内置角色（isSystem）不允许删除或改编码。
 */
@Injectable()
export class RoleService {
  constructor(
    private readonly repo: RoleRepository,
    private readonly accessService: AccessService,
    private readonly auditService: AuditService,
  ) {}

  async list() {
    const roles = await this.repo.findAll();
    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      nameZh: role.nameZh,
      nameVi: role.nameVi,
      nameEn: role.nameEn,
      description: role.description,
      isSystem: role.isSystem,
      status: role.status,
      permissionCount: role._count.rolePermissions,
      userCount: role._count.userRoles,
    }));
  }

  async detail(id: string) {
    const role = await this.repo.findById(id);
    if (!role) throw new BizException(ERRORS.SYS_NOT_FOUND, 'role not found');
    return {
      id: role.id,
      code: role.code,
      nameZh: role.nameZh,
      nameVi: role.nameVi,
      nameEn: role.nameEn,
      description: role.description,
      isSystem: role.isSystem,
      status: role.status,
      userCount: role._count.userRoles,
      permissions: role.rolePermissions.map((rp) => ({
        code: rp.permission.code,
        nameZh: rp.permission.nameZh,
        nameVi: rp.permission.nameVi,
        type: rp.permission.type,
        module: rp.permission.module,
      })),
      dataScopes: role.dataScopes.map((scope) => ({
        scopeType: scope.scopeType,
        scopeId: scope.scopeId,
      })),
    };
  }

  async create(dto: CreateRoleDto, auth: RequestAuth) {
    if (await this.repo.findByCode(dto.code)) {
      throw new BizException(ERRORS.SYS_CONFLICT, `role code ${dto.code} exists`);
    }
    const role = await this.repo.create({ ...dto });
    await this.audit(auth, 'create', role.id, { code: role.code });
    return role;
  }

  async update(id: string, dto: UpdateRoleDto, auth: RequestAuth) {
    const role = await this.repo.findById(id);
    if (!role) throw new BizException(ERRORS.SYS_NOT_FOUND, 'role not found');
    const { code, ...rest } = dto;
    if (code && code !== role.code) {
      throw new BizException(
        ERRORS.SYS_CONFLICT,
        role.isSystem ? '内置角色编码不允许修改' : '角色编码创建后不可修改',
      );
    }
    const updated = await this.repo.update(id, { ...rest });
    if (typeof dto.status === 'number') await this.invalidateRoleUsers(id);
    await this.audit(auth, 'update', id, dto as unknown as Record<string, unknown>);
    return updated;
  }

  async remove(id: string, auth: RequestAuth) {
    const role = await this.repo.findById(id);
    if (!role) throw new BizException(ERRORS.SYS_NOT_FOUND, 'role not found');
    if (role.isSystem) throw new BizException(ERRORS.SYS_CONFLICT, '内置角色不允许删除');
    if (role._count.userRoles > 0) {
      throw new BizException(ERRORS.SYS_CONFLICT, '角色下仍有用户，先解除绑定');
    }
    await this.repo.softDelete(id);
    await this.audit(auth, 'delete', id, { code: role.code });
    return { deleted: true };
  }

  async setPermissions(id: string, dto: SetRolePermissionsDto, auth: RequestAuth) {
    const role = await this.repo.findById(id);
    if (!role) throw new BizException(ERRORS.SYS_NOT_FOUND, 'role not found');
    if (!hasPermission(auth.permissions, PERM.ROLE_MANAGE)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN);
    }
    if (role.code === 'SUPER_ADMIN') {
      throw new BizException(ERRORS.SYS_CONFLICT, '超级管理员权限不允许修改');
    }

    const found = await this.repo.findPermissionIdsByCodes(dto.codes);
    if (found.length !== dto.codes.length) {
      const known = new Set(found.map((p) => p.code));
      const missing = dto.codes.filter((c) => !known.has(c));
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `未知权限码: ${missing.join(',')}`);
    }

    await this.repo.replacePermissions(id, found.map((p) => p.id));
    await this.invalidateRoleUsers(id);
    await this.audit(auth, 'set-permissions', id, { count: found.length });
    return { count: found.length };
  }

  async setDataScopes(id: string, dto: SetRoleDataScopesDto, auth: RequestAuth) {
    const role = await this.repo.findById(id);
    if (!role) throw new BizException(ERRORS.SYS_NOT_FOUND, 'role not found');
    if (role.code === 'SUPER_ADMIN') {
      throw new BizException(ERRORS.SYS_CONFLICT, '超级管理员数据范围不允许修改');
    }
    for (const scope of dto.scopes) {
      if (scope.scopeType === 'DEPT' && !scope.scopeId) {
        throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'DEPT 范围必须指定组织 id');
      }
      if (scope.scopeType === 'ALL' && scope.scopeId) {
        throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'ALL 范围不能指定组织 id');
      }
    }

    await this.repo.replaceDataScopes(
      id,
      dto.scopes.map((scope) => ({
        scopeType: scope.scopeType,
        scopeId: scope.scopeType === 'DEPT' ? (scope.scopeId ?? null) : null,
      })),
    );
    await this.invalidateRoleUsers(id);
    await this.audit(auth, 'set-data-scopes', id, { scopes: dto.scopes as unknown as unknown[] });
    return { count: dto.scopes.length };
  }

  private async invalidateRoleUsers(roleId: string): Promise<void> {
    const holders = await this.repo.findUserIdsByRole(roleId);
    for (const holder of holders) this.accessService.invalidate(holder.userId);
  }

  private audit(
    auth: RequestAuth,
    action: string,
    targetId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditService.write({
      module: 'role',
      action,
      targetType: 'role',
      targetId,
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload,
    });
  }
}