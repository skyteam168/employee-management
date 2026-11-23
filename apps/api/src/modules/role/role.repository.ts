import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class RoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(): Promise<Array<Role & { _count: { rolePermissions: number; userRoles: number } }>> {
    return this.prisma.role.findMany({
      where: { deletedAt: null },
      orderBy: [{ isSystem: 'desc' }, { code: 'asc' }],
      include: { _count: { select: { rolePermissions: true, userRoles: true } } },
    });
  }

  findById(id: string) {
    return this.prisma.role.findFirst({
      where: { id, deletedAt: null },
      include: {
        rolePermissions: { include: { permission: true } },
        dataScopes: true,
        _count: { select: { userRoles: true } },
      },
    });
  }

  findByCode(code: string): Promise<Role | null> {
    return this.prisma.role.findUnique({ where: { code } });
  }

  create(data: Prisma.RoleUncheckedCreateInput): Promise<Role> {
    return this.prisma.role.create({ data });
  }

  update(id: string, data: Prisma.RoleUncheckedUpdateInput): Promise<Role> {
    return this.prisma.role.update({ where: { id }, data });
  }

  softDelete(id: string): Promise<Role> {
    return this.prisma.role.update({
      where: { id },
      data: { deletedAt: new Date(), status: 0 },
    });
  }

  findPermissionIdsByCodes(codes: string[]): Promise<Array<{ id: string; code: string }>> {
    if (codes.length === 0) return Promise.resolve([]);
    return this.prisma.permission.findMany({
      where: { code: { in: codes } },
      select: { id: true, code: true },
    });
  }

  async replacePermissions(roleId: string, permissionIds: string[]): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      this.prisma.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({ roleId, permissionId })),
        skipDuplicates: true,
      }),
    ]);
  }

  async replaceDataScopes(
    roleId: string,
    scopes: Array<{ scopeType: 'ALL' | 'DEPT' | 'SELF'; scopeId: string | null }>,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.roleDataScope.deleteMany({ where: { roleId } }),
      this.prisma.roleDataScope.createMany({
        data: scopes.map((scope) => ({ roleId, scopeType: scope.scopeType, scopeId: scope.scopeId })),
      }),
    ]);
  }

  /** 角色权限或数据范围变更后，所有持有该角色的用户都要失效缓存 */
  findUserIdsByRole(roleId: string): Promise<Array<{ userId: string }>> {
    return this.prisma.userRole.findMany({ where: { roleId }, select: { userId: true } });
  }
}