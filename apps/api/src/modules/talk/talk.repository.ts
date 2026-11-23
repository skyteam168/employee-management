import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { ResolvedScope } from '../../core/context/auth-context';

/** 参与人按顺序返回，前端按原顺序展示 */
const participantOrder = { sortOrder: 'asc' as const };

/** 附件新的在前 */
const attachmentOrder = { createdAt: 'asc' as const };

/** 员工最小投影：列表只要工号姓名部门，不带敏感字段 */
const employeeSelect = {
  id: true,
  employeeNo: true,
  displayName: true,
  deptId: true,
  dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
} satisfies Prisma.EmployeeSelect;

export const talkListInclude = {
  employee: { select: employeeSelect },
  _count: { select: { participants: true, attachments: true } },
} satisfies Prisma.TalkRecordInclude;

export const talkDetailInclude = {
  employee: { select: employeeSelect },
  participants: { orderBy: participantOrder },
  attachments: { orderBy: attachmentOrder },
} satisfies Prisma.TalkRecordInclude;

export type TalkRow = Prisma.TalkRecordGetPayload<{ include: typeof talkListInclude }>;
export type TalkDetailRow = Prisma.TalkRecordGetPayload<{ include: typeof talkDetailInclude }>;
export type TalkAttachmentRow = Prisma.TalkAttachmentGetPayload<object>;

export interface TalkListFilter {
  employeeId?: string;
  deptId?: string;
  type?: string;
  secrecy?: 'NORMAL' | 'INTERNAL' | 'CONFIDENTIAL';
  from?: Date;
  to?: Date;
  keyword?: string;
  scope: ResolvedScope;
}

/** 新建/更新入参（已过 DTO 校验，日期已转 Date） */
export interface TalkWriteData {
  employeeId: string;
  talkAt: Date;
  type: string;
  secrecy: 'NORMAL' | 'INTERNAL' | 'CONFIDENTIAL';
  topic: string;
  content?: string | null;
  talkerId?: string | null;
  talkerName?: string | null;
  deptId: string | null;
  participants: Array<{
    role: 'TALKER' | 'PARTICIPANT' | 'RECORDER';
    name: string;
    employeeId?: string | null;
    userId?: string | null;
    sortOrder: number;
  }>;
}

/**
 * 谈话记录数据访问（M2-01）。
 * - 数据范围在 buildWhere 里强制拼装，调用方无法绕过（rule.md §4.3）；
 * - 删除一律软删（rule.md §5.8），更新/删除带版本号做乐观锁；
 * - 附件关联 `sys_file` 行，磁盘文件由 storage 负责，这里只留元数据。
 */
@Injectable()
export class TalkRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 数据范围 → where 片段：员工任职部门在范围内，或记录就是本人的 */
  private scopeWhere(scope: ResolvedScope): Prisma.TalkRecordWhereInput {
    if (scope.all) return {};
    const or: Prisma.TalkRecordWhereInput[] = [];
    if (scope.deptIds.length > 0) or.push({ employee: { deptId: { in: scope.deptIds } } });
    if (scope.selfEmployeeId) or.push({ employeeId: scope.selfEmployeeId });
    return or.length > 0 ? { OR: or } : { id: { in: [] } };
  }

  private buildWhere(filter: TalkListFilter): Prisma.TalkRecordWhereInput {
    const and: Prisma.TalkRecordWhereInput[] = [{ deletedAt: null }, this.scopeWhere(filter.scope)];

    if (filter.employeeId) and.push({ employeeId: filter.employeeId });
    if (filter.deptId) and.push({ employee: { deptId: filter.deptId } });
    if (filter.type) and.push({ type: filter.type });
    if (filter.secrecy) and.push({ secrecy: filter.secrecy });
    if (filter.from || filter.to) {
      and.push({ talkAt: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) } });
    }
    if (filter.keyword) {
      const keyword = filter.keyword.trim();
      and.push({
        OR: [
          { topic: { contains: keyword } },
          { employee: { employeeNo: { contains: keyword } } },
          { employee: { displayName: { contains: keyword } } },
        ],
      });
    }
    return { AND: and };
  }

  async page(
    filter: TalkListFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: TalkRow[]; total: number }> {
    const where = this.buildWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.talkRecord.findMany({
        where,
        include: talkListInclude,
        orderBy: [{ talkAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.talkRecord.count({ where }),
    ]);
    return { items, total };
  }

  /** 详情按范围取，越权与不存在同样返回 null，由 service 转 404 */
  findDetail(id: string, scope: ResolvedScope): Promise<TalkDetailRow | null> {
    return this.prisma.talkRecord.findFirst({
      where: { AND: [{ id, deletedAt: null }, this.scopeWhere(scope)] },
      include: talkDetailInclude,
    });
  }

  findEmployee(id: string) {
    return this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, employeeNo: true, displayName: true, deptId: true, employmentStatus: true },
    });
  }

  async create(
    data: TalkWriteData,
    audit: { userId: string | null },
  ): Promise<TalkDetailRow> {
    return this.prisma.talkRecord.create({
      data: {
        employeeId: data.employeeId,
        talkAt: data.talkAt,
        type: data.type,
        secrecy: data.secrecy,
        topic: data.topic,
        content: data.content ?? null,
        talkerId: data.talkerId ?? null,
        talkerName: data.talkerName ?? null,
        deptId: data.deptId,
        createdBy: audit.userId,
        updatedBy: audit.userId,
        participants: {
          create: data.participants.map((p, index) => ({
            role: p.role,
            name: p.name,
            employeeId: p.employeeId ?? null,
            userId: p.userId ?? null,
            sortOrder: p.sortOrder ?? index,
          })),
        },
      },
      include: talkDetailInclude,
    });
  }

  /**
   * 更新：带版本号与范围条件，返回受影响行数。
   * 参与人整体替换（先删后建），与前端「表单里编辑整组参与人」的交互一致。
   */
  async update(
    id: string,
    version: number | undefined,
    data: TalkWriteData,
    scope: ResolvedScope,
    audit: { userId: string | null },
  ): Promise<number> {
    const where: Prisma.TalkRecordWhereInput = {
      AND: [
        { id, deletedAt: null },
        ...(version ? [{ version }] : []),
        this.scopeWhere(scope),
      ],
    };
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.talkRecord.updateMany({
        where,
        data: {
          employeeId: data.employeeId,
          talkAt: data.talkAt,
          type: data.type,
          secrecy: data.secrecy,
          topic: data.topic,
          content: data.content ?? null,
          talkerId: data.talkerId ?? null,
          talkerName: data.talkerName ?? null,
          deptId: data.deptId,
          updatedBy: audit.userId,
          version: { increment: 1 },
        },
      });
      if (result.count === 0) return 0;
      await tx.talkParticipant.deleteMany({ where: { talkId: id } });
      if (data.participants.length > 0) {
        await tx.talkParticipant.createMany({
          data: data.participants.map((p, index) => ({
            talkId: id,
            role: p.role,
            name: p.name,
            employeeId: p.employeeId ?? null,
            userId: p.userId ?? null,
            sortOrder: p.sortOrder ?? index,
          })),
        });
      }
      return result.count;
    });
  }

  /** 软删：附件与参与人保留，便于审计追溯 */
  async softDelete(
    id: string,
    scope: ResolvedScope,
    audit: { userId: string | null },
  ): Promise<number> {
    const result = await this.prisma.talkRecord.updateMany({
      where: { AND: [{ id, deletedAt: null }, this.scopeWhere(scope)] },
      data: { deletedAt: new Date(), updatedBy: audit.userId, version: { increment: 1 } },
    });
    return result.count;
  }

  /** 概要统计：总数、本月、机密数、涉及员工数、按类型分布 */
  async summary(filter: TalkListFilter): Promise<{
    total: number;
    monthTotal: number;
    confidential: number;
    employeeCount: number;
    byType: Array<{ type: string; count: number }>;
  }> {
    const where = this.buildWhere(filter);
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const [total, monthTotal, confidential, distinctEmployees, byTypeRaw] =
      await this.prisma.$transaction([
        this.prisma.talkRecord.count({ where }),
        this.prisma.talkRecord.count({ where: { AND: [where, { talkAt: { gte: monthStart } }] } }),
        this.prisma.talkRecord.count({ where: { AND: [where, { secrecy: 'CONFIDENTIAL' }] } }),
        this.prisma.talkRecord.findMany({ where, distinct: ['employeeId'], select: { employeeId: true } }),
        this.prisma.talkRecord.groupBy({
          by: ['type'],
          where,
          orderBy: { type: 'asc' },
          _count: { _all: true },
        }),
      ]);
    // groupBy 的 _count 类型在 Prisma 6 里是宽泛联合，显式收敛成实际返回结构
    const byType = byTypeRaw as unknown as Array<{ type: string; _count: { _all: number } }>;
    return {
      total,
      monthTotal,
      confidential,
      employeeCount: distinctEmployees.length,
      byType: byType
        .map((row) => ({ type: row.type, count: row._count._all }))
        .sort((a, b) => b.count - a.count),
    };
  }

  // ---------- 附件 ----------

  createFileObject(data: {
    objectKey: string;
    originalName: string;
    mimeType: string | null;
    size: number;
    sha256: string;
    uploadedBy: string | null;
  }) {
    return this.prisma.fileObject.create({
      data: {
        bucket: 'local',
        bizType: 'talk',
        objectKey: data.objectKey,
        originalName: data.originalName,
        mimeType: data.mimeType,
        size: data.size,
        sha256: data.sha256,
        uploadedBy: data.uploadedBy,
      },
    });
  }

  createAttachment(data: {
    talkId: string;
    fileId: string;
    objectKey: string;
    fileName: string;
    mimeType: string | null;
    size: number;
    uploadedBy: string | null;
  }) {
    return this.prisma.talkAttachment.create({ data });
  }

  findAttachment(talkId: string, attachmentId: string): Promise<TalkAttachmentRow | null> {
    return this.prisma.talkAttachment.findFirst({ where: { id: attachmentId, talkId } });
  }

  deleteAttachment(attachmentId: string) {
    return this.prisma.talkAttachment.delete({ where: { id: attachmentId } });
  }

  countAttachments(talkId: string) {
    return this.prisma.talkAttachment.count({ where: { talkId } });
  }
}