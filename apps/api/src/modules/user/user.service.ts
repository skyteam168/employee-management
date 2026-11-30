import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { AuditService } from '../../core/audit/audit.service';
import { AccessService } from '../../core/access/access.service';
import type { RequestAuth } from '../../core/context/auth-context';
import { UserRepository } from './user.repository';
import type {
  AssignRolesDto,
  CreateUserDto,
  ResetPasswordDto,
  UpdateUserDto,
  UserQueryDto,
} from './dto/user.dto';

/**
 * 用户与授权用例（M0-14）。任何角色变更都要清权限缓存，否则最长 60s 内仍是旧权限。
 */
@Injectable()
export class UserService {
  constructor(
    private readonly repo: UserRepository,
    private readonly accessService: AccessService,
    private readonly auditService: AuditService,
  ) {}

  async list(query: UserQueryDto) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 20, 200);
    const { items, total } = await this.repo.findPage(
      { keyword: query.keyword, status: query.status },
      page,
      pageSize,
    );
    return {
      items: items.map((item) => ({
        ...item,
        roles: item.userRoles.map((ur) => ur.role),
        userRoles: undefined,
        lastLoginAt: item.lastLoginAt?.toISOString() ?? null,
        lockedUntil: item.lockedUntil?.toISOString() ?? null,
        createdAt: item.createdAt.toISOString(),
      })),
      total,
      page,
      pageSize,
    };
  }

  async detail(id: string) {
    const user = await this.repo.findById(id);
    if (!user) throw new BizException(ERRORS.SYS_NOT_FOUND, 'user not found');
    return {
      ...user,
      roleIds: user.userRoles.map((ur) => ur.roleId),
      userRoles: undefined,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      lockedUntil: user.lockedUntil?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async create(dto: CreateUserDto, auth: RequestAuth) {
    const exists = await this.repo.findByUsername(dto.username);
    if (exists) throw new BizException(ERRORS.SYS_CONFLICT, `username ${dto.username} exists`);

    const roleIds = dto.roleIds ?? [];
    if (roleIds.length > 0 && (await this.repo.countRolesByIds(roleIds)) !== roleIds.length) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '存在无效角色');
    }

    const hash = await bcrypt.hash(dto.password, 10);
    const created = await this.repo.create(
      {
        username: dto.username,
        password: hash,
        displayName: dto.displayName,
        employeeId: dto.employeeId ?? null,
        status: dto.status ?? 1,
      },
      roleIds,
    );
    await this.audit(auth, 'create', created.id, { username: created.username, roleIds });
    return created;
  }

  async update(id: string, dto: UpdateUserDto, auth: RequestAuth) {
    const current = await this.repo.findById(id);
    if (!current) throw new BizException(ERRORS.SYS_NOT_FOUND, 'user not found');

    const updated = await this.repo.update(id, {
      displayName: dto.displayName,
      employeeId: dto.employeeId,
      status: dto.status,
    });
    // M6-30-5：管理员把账号停用（status 置非 1）时递增令牌版本，
    // 该账号已签发的 access / refresh 令牌立即失效；重新启用后需重新登录（旧令牌不回魂）。
    if (dto.status !== undefined && dto.status !== 1) await this.repo.bumpTokenVersion(id);
    this.accessService.invalidate(id);
    return updated;
  }

  async resetPassword(id: string, dto: ResetPasswordDto, auth: RequestAuth) {
    const user = await this.repo.findById(id);
    if (!user) throw new BizException(ERRORS.SYS_NOT_FOUND, 'user not found');
    const hash = await bcrypt.hash(dto.newPassword, 10);
    await this.repo.updatePassword(id, hash);
    // M6-30-5：管理员重置口令后，该账号原有的登录一律失效，必须用新口令重新登录
    await this.repo.bumpTokenVersion(id);
    this.accessService.invalidate(id);
    await this.audit(auth, 'reset-password', id, { username: user.username });
    return { reset: true };
  }

  async assignRoles(id: string, dto: AssignRolesDto, auth: RequestAuth) {
    const user = await this.repo.findById(id);
    if (!user) throw new BizException(ERRORS.SYS_NOT_FOUND, 'user not found');
    if (dto.roleIds.length > 0 && (await this.repo.countRolesByIds(dto.roleIds)) !== dto.roleIds.length) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '存在无效角色');
    }
    await this.repo.replaceRoles(id, dto.roleIds);
    this.accessService.invalidate(id);
    await this.audit(auth, 'assign-roles', id, { roleIds: dto.roleIds });
    return { roleIds: dto.roleIds };
  }

  async remove(id: string, auth: RequestAuth) {
    if (id === auth.userId) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '不能删除当前登录账号');
    }
    const user = await this.repo.findById(id);
    if (!user) throw new BizException(ERRORS.SYS_NOT_FOUND, 'user not found');
    await this.repo.softDelete(id);
    this.accessService.invalidate(id);
    await this.audit(auth, 'delete', id, { username: user.username });
    return { deleted: true };
  }

  private audit(
    auth: RequestAuth,
    action: string,
    targetId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditService.write({
      module: 'user',
      action,
      targetType: 'user',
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