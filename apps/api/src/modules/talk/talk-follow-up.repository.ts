import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { ResolvedScope } from '../../core/context/auth-context';

/** 谈话上下文投影：待办列表要显示谈话主题、日期与被谈话员工 */
const talkContextSelect = {
  id: true,
  topic: true,
  talkAt: true,
  employeeId: true,
  deptId: true,
  secrecy: true,
  createdBy: true,
  talkerId: true,
  employee: {
    select: {
      id: true,
      employeeNo: true,
      displayName: true,
      deptId: true,
      dept: { select: { nameZh: true, nameVi: true, nameEn: true } },
    },
  },
} satisfies Prisma.TalkRecordSelect;

const ownerSelect = {
  id: true,
  employeeNo: true,
  displayName: true,
} satisfies Prisma.EmployeeSelect;

export const followUpInclude = {
  talk: { select: talkContextSelect },
  owner: { select: ownerSelect },
} satisfies Prisma.TalkFollowUpInclude;

export type FollowUpRow = Prisma.TalkFollowUpGetPayload<{ include: typeof followUpInclude }>;

export interface FollowUpFilter {
  /** 只看某条谈话记录下的待办 */
  talkId?: string;
  /** 被谈话员工 */
  employeeId?: string;
  ownerId?: string;
  status?: 'PENDING' | 'DONE';
  /** true 只看逾期，false 只看未逾期；不传为全部 */
  overdue?: boolean;
  dueFrom?: Date;
  dueTo?: Date;
  keyword?: string;
  /** 当天零点（UTC）：逾期判定与统计共用同一口径，由 Service 传入 */
  today: Date;
  scope: ResolvedScope;
  /** 机密谈话的可见性口径，与 TalkService.canSeeContent 保持一致 */
  viewer: { userId: string; canSensitive: boolean };
}

/** 新建/更新入参（已过 DTO 校验，日期已转 Date） */
export interface FollowUpWriteData {
  title: string;
  ownerId: string | null;
  ownerName: string | null;
  dueDate: Date;
  status: 'PENDING' | 'DONE';
  doneAt: Date | null;
  remark: string | null;
}

/**
 * 谈话跟进事项数据访问（M2-02）。
 * - 数据范围继承所属谈话记录（员工任职部门 / 本人），在 buildWhere 里强制拼装，调用方无法绕过；
 * - 机密谈话的跟进事项对无敏感权限账号隐藏（与正文遮蔽同一口径）；
 * - 删除一律软删（rule.md §5.8），更新/删除带版本号做乐观锁。
 */
@Injectable()
export class TalkFollowUpRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 数据范围 → where 片段：谈话归属员工在范围内，或谈话对象就是本人 */
  private scopeWhere(scope: ResolvedScope): Prisma.TalkFollowUpWhereInput {
    if (scope.all) return {};
    const or: Prisma.TalkFollowUpWhereInput[] = [];
    if (scope.deptIds.length > 0) or.push({ talk: { employee: { deptId: { in: scope.deptIds } } } });
    if (scope.selfEmployeeId) or.push({ talk: { employeeId: scope.selfEmployeeId } });
    return or.length > 0 ? { OR: or } : { id: { in: [] } };
  }

  /** 机密谈话遮蔽：无敏感权限者只能看到非机密谈话的待办，或本人创建/主谈的谈话待办 */
  private confidentialWhere(viewer: FollowUpFilter['viewer']): Prisma.TalkFollowUpWhereInput {
    if (viewer.canSensitive) return {};
    return {
      OR: [
        { talk: { secrecy: { not: 'CONFIDENTIAL' } } },
        { talk: { createdBy: viewer.userId } },
        { talk: { talkerId: viewer.userId } },
      ],
    };
  }

  private buildWhere(filter: FollowUpFilter): Prisma.TalkFollowUpWhereInput {
    const and: Prisma.TalkFollowUpWhereInput[] = [
      { deletedAt: null },
      // 谈话记录被软删后，其待办不再出现在任何列表/统计里（否则会推给责任人已作废的事项）
      { talk: { deletedAt: null } },
      this.scopeWhere(filter.scope),
      this.confidentialWhere(filter.viewer),
    ];

    if (filter.talkId) and.push({ talkId: filter.talkId });
    if (filter.employeeId) and.push({ talk: { employeeId: filter.employeeId } });
    if (filter.ownerId) and.push({ ownerId: filter.ownerId });
    if (filter.status) and.push({ status: filter.status });
    if (filter.overdue === true) and.push({ status: 'PENDING', dueDate: { lt: filter.today } });
    if (filter.overdue === false) {
      and.push({
        OR: [{ status: 'DONE' }, { dueDate: { gte: filter.today } }],
      });
    }
    if (filter.dueFrom || filter.dueTo) {
      and.push({
        dueDate: {
          ...(filter.dueFrom ? { gte: filter.dueFrom } : {}),
          ...(filter.dueTo ? { lte: filter.dueTo } : {}),
        },
      });
    }
    if (filter.keyword) {
      const kw = filter.keyword;
      and.push({
        OR: [
          { title: { contains: kw } },
          { remark: { contains: kw } },
          { ownerName: { contains: kw } },
          { owner: { displayName: { contains: kw } } },
          { talk: { topic: { contains: kw } } },
          { talk: { employee: { displayName: { contains: kw } } } },
          { talk: { employee: { employeeNo: { contains: kw } } } },
        ],
      });
    }

    return { AND: and };
  }

  async list(
    filter: FollowUpFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: FollowUpRow[]; total: number }> {
    const where = this.buildWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.talkFollowUp.findMany({
        where,
        // 待办在前（枚举声明顺序），同状态按截止日升序
        orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: followUpInclude,
      }),
      this.prisma.talkFollowUp.count({ where }),
    ]);
    return { items, total };
  }

  /** 某条谈话记录下的全部待办（详情抽屉用，不分页） */
  findManyByTalk(talkId: string, filter: Omit<FollowUpFilter, 'talkId'>): Promise<FollowUpRow[]> {
    const where = this.buildWhere({ ...filter, talkId });
    return this.prisma.talkFollowUp.findMany({
      where,
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'asc' }],
      take: 200,
      include: followUpInclude,
    });
  }

  findOne(talkId: string, id: string, filter: Omit<FollowUpFilter, 'talkId'>): Promise<FollowUpRow | null> {
    const where = this.buildWhere({ ...filter, talkId });
    return this.prisma.talkFollowUp.findFirst({ where: { AND: [where, { id }] }, include: followUpInclude });
  }

  /** 概要统计：与列表同 where，逾期/临期口径统一由 today 决定 */
  async summary(
    filter: FollowUpFilter,
  ): Promise<{ total: number; pending: number; overdue: number; dueSoon: number; done: number }> {
    const where = this.buildWhere(filter);
    const dueSoonEnd = new Date(filter.today.getTime() + 6 * 86_400_000);
    const [total, pending, overdue, dueSoon, done] = await this.prisma.$transaction([
      this.prisma.talkFollowUp.count({ where }),
      this.prisma.talkFollowUp.count({ where: { AND: [where, { status: 'PENDING' }] } }),
      this.prisma.talkFollowUp.count({
        where: { AND: [where, { status: 'PENDING', dueDate: { lt: filter.today } }] },
      }),
      this.prisma.talkFollowUp.count({
        where: {
          AND: [where, { status: 'PENDING', dueDate: { gte: filter.today, lte: dueSoonEnd } }],
        },
      }),
      this.prisma.talkFollowUp.count({ where: { AND: [where, { status: 'DONE' }] } }),
    ]);
    return { total, pending, overdue, dueSoon, done };
  }

  create(talkId: string, data: FollowUpWriteData, audit: { userId: string }): Promise<FollowUpRow> {
    return this.prisma.talkFollowUp.create({
      data: {
        talkId,
        title: data.title,
        ownerId: data.ownerId,
        ownerName: data.ownerName,
        dueDate: data.dueDate,
        status: data.status,
        doneAt: data.doneAt,
        remark: data.remark,
        createdBy: audit.userId,
        updatedBy: audit.userId,
      },
      include: followUpInclude,
    });
  }

  /** 乐观锁更新：版本号不匹配或已被删除时返回 0，由 Service 抛 409 */
  async update(
    talkId: string,
    id: string,
    version: number,
    data: FollowUpWriteData,
    filter: Omit<FollowUpFilter, 'talkId'>,
    audit: { userId: string },
  ): Promise<number> {
    const where = this.buildWhere({ ...filter, talkId });
    const result = await this.prisma.talkFollowUp.updateMany({
      where: { AND: [where, { id }, { version }] },
      data: {
        title: data.title,
        ownerId: data.ownerId,
        ownerName: data.ownerName,
        dueDate: data.dueDate,
        status: data.status,
        doneAt: data.doneAt,
        remark: data.remark,
        updatedBy: audit.userId,
        version: { increment: 1 },
      },
    });
    return result.count;
  }

  async softDelete(
    talkId: string,
    id: string,
    filter: Omit<FollowUpFilter, 'talkId'>,
    audit: { userId: string },
  ): Promise<number> {
    const where = this.buildWhere({ ...filter, talkId });
    const result = await this.prisma.talkFollowUp.updateMany({
      where: { AND: [where, { id }] },
      data: { deletedAt: new Date(), updatedBy: audit.userId, version: { increment: 1 } },
    });
    return result.count;
  }

  /** 责任人存在性校验（是否在数据范围内由 Service 判定） */
  findEmployee(employeeId: string): Promise<{ id: string; deptId: string; displayName: string } | null> {
    return this.prisma.employee.findFirst({
      where: { id: employeeId, deletedAt: null },
      select: { id: true, deptId: true, displayName: true },
    });
  }
}