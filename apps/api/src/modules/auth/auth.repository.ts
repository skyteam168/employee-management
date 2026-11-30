import { Injectable } from '@nestjs/common';
import type { Employee, User } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

type UserWithEmployee = User & { employee: Employee | null };

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByUsername(username: string): Promise<UserWithEmployee | null> {
    return this.prisma.user.findFirst({
      where: { username, deletedAt: null },
      include: { employee: true },
    });
  }

  findById(id: string): Promise<UserWithEmployee | null> {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: { employee: true },
    });
  }

  markLoginSuccess(id: string) {
    return this.prisma.user.update({
      where: { id },
      data: { lastLoginAt: new Date(), loginFailCount: 0, lockedUntil: null },
    });
  }

  markLoginFailure(id: string, failCount: number, lockedUntil: Date | null) {
    return this.prisma.user.update({
      where: { id },
      data: { loginFailCount: failCount, lockedUntil },
    });
  }

  /** M6-30-5：递增令牌版本，使该账号已签发的 access / refresh 令牌立即失效 */
  bumpTokenVersion(id: string) {
    return this.prisma.user.update({
      where: { id },
      data: { tokenVersion: { increment: 1 } },
    });
  }

  updatePassword(id: string, passwordHash: string) {
    return this.prisma.user.update({ where: { id }, data: { password: passwordHash, mustChangePassword: false } });
  }
}
