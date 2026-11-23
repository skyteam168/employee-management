import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface AuditWriteInput {
  traceId?: string | null;
  userId?: string | null;
  username?: string | null;
  module: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  method?: string | null;
  path?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  payload?: unknown;
  success?: boolean;
  errorCode?: number | null;
  durationMs?: number | null;
}

export interface AuditListFilter {
  username?: string;
  module?: string;
  action?: string;
  success?: boolean;
  /** 非 ALL 数据范围时只允许看自己的操作日志 */
  onlyUserId?: string;
  dateFrom?: Date;
  dateTo?: Date;
}

@Injectable()
export class AuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: AuditWriteInput) {
    return this.prisma.auditLog.create({
      data: {
        traceId: data.traceId ?? null,
        userId: data.userId ?? null,
        username: data.username ?? null,
        module: data.module,
        action: data.action,
        targetType: data.targetType ?? null,
        targetId: data.targetId ?? null,
        method: data.method ?? null,
        path: data.path ?? null,
        ip: data.ip ?? null,
        userAgent: data.userAgent ?? null,
        payload: (data.payload ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        success: data.success ?? true,
        errorCode: data.errorCode ?? null,
        durationMs: data.durationMs ?? null,
      },
    });
  }

  private buildWhere(filter: AuditListFilter): Prisma.AuditLogWhereInput {
    const where: Prisma.AuditLogWhereInput = {};
    if (filter.onlyUserId) where.userId = filter.onlyUserId;
    if (filter.username) where.username = { contains: filter.username };
    if (filter.module) where.module = filter.module;
    if (filter.action) where.action = filter.action;
    if (typeof filter.success === 'boolean') where.success = filter.success;
    if (filter.dateFrom || filter.dateTo) {
      where.createdAt = {};
      if (filter.dateFrom) where.createdAt.gte = filter.dateFrom;
      if (filter.dateTo) where.createdAt.lte = filter.dateTo;
    }
    return where;
  }

  async findPage(filter: AuditListFilter, page: number, pageSize: number) {
    const where = this.buildWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total };
  }

  findById(id: string) {
    return this.prisma.auditLog.findUnique({ where: { id } });
  }

  findDistinctModules(): Promise<Array<{ module: string }>> {
    return this.prisma.auditLog.findMany({
      distinct: ['module'],
      select: { module: true },
      orderBy: { module: 'asc' },
    });
  }
}