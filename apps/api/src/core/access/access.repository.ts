import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * 权限与数据范围的数据访问（rule.md §3.1：唯一允许直接使用 Prisma 的一层）。
 */
@Injectable()
export class AccessRepository {
  constructor(private readonly prisma: PrismaService) {}

  findUserWithAccess(userId: string) {
    return this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: {
        employee: { select: { id: true, displayName: true, nameZh: true, nameVi: true, deptId: true } },
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: { select: { code: true } } } },
                dataScopes: { select: { scopeType: true, scopeId: true } },
              },
            },
          },
        },
      },
    });
  }

  findDeptsByIds(ids: string[]) {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.dept.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, path: true },
    });
  }

  findDeptLabels(ids: string[]) {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.dept.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, nameZh: true, nameVi: true },
    });
  }

  /** 按路径前缀取子树（参数化 IN，禁止字符串拼 SQL） */
  findDescendantDeptIds(basePaths: string[]) {
    if (basePaths.length === 0) return Promise.resolve([]);
    return this.prisma.dept.findMany({
      where: {
        deletedAt: null,
        OR: basePaths.map((path) => ({ path: { startsWith: path } })),
      },
      select: { id: true },
    });
  }
}