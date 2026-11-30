import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface UserListFilter {
  keyword?: string;
  status?: number;
}

@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(filter: UserListFilter, page: number, pageSize: number) {
    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (typeof filter.status === 'number') where.status = filter.status;
    if (filter.keyword) {
      where.OR = [
        { username: { contains: filter.keyword } },
        { displayName: { contains: filter.keyword } },
      ];
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          username: true,
          displayName: true,
          employeeId: true,
          employee: { select: { id: true, employeeNo: true, nameZh: true, nameVi: true } },
          status: true,
          lastLoginAt: true,
          lockedUntil: true,
          createdAt: true,
          userRoles: {
            select: {
              role: { select: { id: true, code: true, nameZh: true, nameVi: true, nameEn: true } },
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }

  findById(id: string) {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        username: true,
        displayName: true,
        employeeId: true,
        status: true,
        lastLoginAt: true,
        lockedUntil: true,
        createdAt: true,
        updatedAt: true,
        userRoles: { select: { roleId: true } },
      },
    });
  }

  findByUsername(username: string) {
    return this.prisma.user.findUnique({ where: { username } });
  }

  create(data: Prisma.UserUncheckedCreateInput, roleIds: string[]) {
    return this.prisma.user.create({
      data: {
        ...data,
        userRoles: { create: roleIds.map((roleId) => ({ roleId })) },
      },
      select: { id: true, username: true, displayName: true },
    });
  }

  update(id: string, data: Prisma.UserUncheckedUpdateInput) {
    return this.prisma.user.update({
      where: { id },
      data,
      select: { id: true, username: true, displayName: true, status: true },
    });
  }

  updatePassword(id: string, passwordHash: string) {
    return this.prisma.user.update({
      where: { id },
      data: { password: passwordHash, loginFailCount: 0, lockedUntil: null },
    });
  }

  async replaceRoles(userId: string, roleIds: string[]): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.userRole.deleteMany({ where: { userId } }),
      this.prisma.userRole.createMany({
        data: roleIds.map((roleId) => ({ userId, roleId })),
        skipDuplicates: true,
      }),
    ]);
  }

  countRolesByIds(roleIds: string[]): Promise<number> {
    if (roleIds.length === 0) return Promise.resolve(0);
    return this.prisma.role.count({ where: { id: { in: roleIds }, deletedAt: null, status: 1 } });
  }

  softDelete(id: string) {
    return this.prisma.user.update({
      where: { id },
      data: { deletedAt: new Date(), status: 0, tokenVersion: { increment: 1 } },
    });
  }

  /** M6-30-5：递增令牌版本，使该账号已签发的 access / refresh 令牌立即失效 */
  bumpTokenVersion(id: string) {
    return this.prisma.user.update({
      where: { id },
      data: { tokenVersion: { increment: 1 } },
    });
  }
}