import { Injectable } from '@nestjs/common';
import { ExamTaskStatus, ExamTaskTargetKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/** 列表投影：试卷摘要与参与人数用 relation/_count，题干等大字段留给详情 */
export const taskListSelect = {
  id: true,
  code: true,
  titleZh: true,
  titleVi: true,
  titleEn: true,
  startAt: true,
  endAt: true,
  maxAttempts: true,
  /** M3-07 防作弊开关 */
  shuffleQuestions: true,
  shuffleOptions: true,
  status: true,
  version: true,
  publishedAt: true,
  closedAt: true,
  updatedAt: true,
  paper: {
    select: {
      id: true,
      code: true,
      titleZh: true,
      titleVi: true,
      totalScore: true,
      passScore: true,
      durationMinutes: true,
    },
  },
  _count: { select: { participants: true, targets: true } },
  targets: {
    take: 3,
    orderBy: { createdAt: 'asc' },
    select: {
      targetType: true,
      dept: { select: { nameZh: true } },
      position: { select: { nameZh: true } },
      employee: { select: { displayName: true } },
    },
  },
} satisfies Prisma.ExamTaskSelect;

/** 详情：目标带展示名，试卷带卷内题数；参与人另分页接口 */
export const taskDetailInclude = {
  paper: {
    select: {
      id: true,
      code: true,
      titleZh: true,
      titleVi: true,
      status: true,
      totalScore: true,
      passScore: true,
      durationMinutes: true,
      _count: { select: { questions: true } },
    },
  },
  targets: {
    orderBy: [{ targetType: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      targetType: true,
      deptId: true,
      positionId: true,
      employeeId: true,
      dept: { select: { nameZh: true, nameVi: true } },
      position: { select: { nameZh: true, nameVi: true } },
      employee: { select: { displayName: true, employeeNo: true } },
    },
  },
  _count: { select: { participants: true } },
} satisfies Prisma.ExamTaskInclude;

export type TaskRow = Prisma.ExamTaskGetPayload<{ select: typeof taskListSelect }>;
export type TaskDetailRow = Prisma.ExamTaskGetPayload<{ include: typeof taskDetailInclude }>;

/** 状态流转/发布重算用的轻量行（含目标但无展示名） */
export const taskStateSelect = {
  id: true,
  code: true,
  paperId: true,
  status: true,
  version: true,
  maxAttempts: true,
  shuffleQuestions: true,
  shuffleOptions: true,
  startAt: true,
  endAt: true,
  targets: { select: { targetType: true, deptId: true, positionId: true, employeeId: true } },
} satisfies Prisma.ExamTaskSelect;

export type TaskStateRow = Prisma.ExamTaskGetPayload<{ select: typeof taskStateSelect }>;

/** 图人查询的统一员工行（dept 带 path 便于回溯命中的部门目标） */
export const employeePickSelect = {
  id: true,
  employeeNo: true,
  displayName: true,
  deptId: true,
  dept: { select: { nameZh: true, path: true } },
  positionId: true,
  positionName: true,
} satisfies Prisma.EmployeeSelect;

export type EmployeePick = Prisma.EmployeeGetPayload<{ select: typeof employeePickSelect }>;

export interface TaskFilter {
  keyword?: string;
  status?: ExamTaskStatus;
  /** 按当前时间算的时间窗：ONGOING 进行中 / NOT_STARTED 待开始 / ENDED 已结束 */
  window?: 'ONGOING' | 'NOT_STARTED' | 'ENDED';
}

export interface TaskWriteData {
  code: string;
  paperId: string;
  titleZh: string;
  titleVi: string;
  titleEn?: string | null;
  remark?: string | null;
  startAt: Date;
  endAt: Date;
  maxAttempts: number;
  /** M3-07 防作弊：开考时是否打乱题目 / 选项顺序 */
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}

export interface TargetWriteData {
  targetType: ExamTaskTargetKind;
  deptId?: string | null;
  positionId?: string | null;
  employeeId?: string | null;
}

export interface ParticipantWriteData {
  employeeId: string;
  sourceType: ExamTaskTargetKind;
  sourceTargetId?: string | null;
}

/** 圈人落到参与人快照的原始行（含展示名，供试算预览直接返回） */
export interface ResolvedParticipant {
  employeeId: string;
  employeeNo: string;
  displayName: string;
  deptName: string | null;
  positionName: string | null;
  sourceType: ExamTaskTargetKind;
  sourceTargetId: string | null;
}

/** 目标指向的组织/人员是否存在（批量查一次） */
export interface TargetRefs {
  depts: Array<{ id: string; path: string; nameZh: string }>;
  positions: Array<{ id: string; nameZh: string }>;
  employees: Array<{
    id: string;
    employeeNo: string;
    displayName: string;
    employmentStatus: string;
    deptId: string;
  }>;
}

/** 业务 where（软删 + 关键字 + 状态 + 时间窗）；数据范围由 service 叠加在 AND 上 */
export function buildTaskWhere(filter: TaskFilter, now = new Date()): Prisma.ExamTaskWhereInput {
  const where: Prisma.ExamTaskWhereInput = { deletedAt: null };
  if (filter.status) where.status = filter.status;
  if (filter.keyword) {
    where.AND = [
      {
        OR: [
          { code: { contains: filter.keyword } },
          { titleZh: { contains: filter.keyword } },
          { titleVi: { contains: filter.keyword } },
          { titleEn: { contains: filter.keyword } },
        ],
      },
    ];
  }
  if (filter.window === 'ONGOING') {
    where.startAt = { lte: now };
    where.endAt = { gte: now };
  } else if (filter.window === 'NOT_STARTED') {
    where.startAt = { gt: now };
  } else if (filter.window === 'ENDED') {
    where.endAt = { lt: now };
  }
  return where;
}

@Injectable()
export class ExamTaskRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(where: Prisma.ExamTaskWhereInput, skip: number, take: number): Promise<[TaskRow[], number]> {
    return this.prisma.$transaction([
      this.prisma.examTask.findMany({
        where,
        select: taskListSelect,
        orderBy: [{ startAt: 'desc' }, { code: 'asc' }],
        skip,
        take,
      }),
      this.prisma.examTask.count({ where }),
    ]);
  }

  async summary(where: Prisma.ExamTaskWhereInput, now = new Date()) {
    const [total, draft, published, closed, ongoing, upcoming, participants, agg] =
      await this.prisma.$transaction([
        this.prisma.examTask.count({ where }),
        this.prisma.examTask.count({ where: { AND: [where, { status: 'DRAFT' }] } }),
        this.prisma.examTask.count({ where: { AND: [where, { status: 'PUBLISHED' }] } }),
        this.prisma.examTask.count({ where: { AND: [where, { status: 'CLOSED' }] } }),
        this.prisma.examTask.count({
          where: { AND: [where, { status: 'PUBLISHED', startAt: { lte: now }, endAt: { gte: now } }] },
        }),
        this.prisma.examTask.count({
          where: { AND: [where, { status: 'PUBLISHED', startAt: { gt: now } }] },
        }),
        this.prisma.examTaskParticipant.count({ where: { task: { is: where } } }),
        this.prisma.examTask.aggregate({ where, _avg: { maxAttempts: true } }),
      ]);
    return { total, draft, published, closed, ongoing, upcoming, participants, avg: agg._avg };
  }

  findDetail(id: string): Promise<TaskDetailRow | null> {
    return this.prisma.examTask.findFirst({
      where: { id, deletedAt: null },
      include: taskDetailInclude,
    });
  }

  findById(id: string): Promise<TaskStateRow | null> {
    return this.prisma.examTask.findFirst({ where: { id, deletedAt: null }, select: taskStateSelect });
  }

  /** 是否落在给定 where 内（用于单条读取/写操作的数据范围复判） */
  async existsVisible(id: string, where: Prisma.ExamTaskWhereInput): Promise<boolean> {
    const row = await this.prisma.examTask.findFirst({
      where: { AND: [{ id, deletedAt: null }, where] },
      select: { id: true },
    });
    return Boolean(row);
  }

  /** 下一个任务编号：T-年份-四位序号（当年最大号 +1） */
  async nextCode(): Promise<string> {
    const prefix = `T-${new Date().getFullYear()}-`;
    const row = await this.prisma.examTask.findFirst({
      where: { code: { startsWith: prefix } },
      orderBy: { code: 'desc' },
      select: { code: true },
    });
    const seq = row ? Number(row.code.slice(prefix.length)) + 1 : 1;
    return `${prefix}${String(Number.isFinite(seq) ? seq : 1).padStart(4, '0')}`;
  }

  async codeExists(code: string, excludeId?: string): Promise<boolean> {
    const row = await this.prisma.examTask.findFirst({
      where: { code, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    return Boolean(row);
  }

  /** 试卷可下发性：存在、未软删、已发布；返回卷内题数用于提示 */
  async paperForAssign(paperId: string) {
    return this.prisma.examPaper.findFirst({
      where: { id: paperId, deletedAt: null },
      select: {
        id: true,
        code: true,
        titleZh: true,
        titleVi: true,
        status: true,
        totalScore: true,
        passScore: true,
        durationMinutes: true,
        _count: { select: { questions: true } },
      },
    });
  }

  /** 校验目标指向的部门/岗位/人员存在且未软删/未停用 */
  async targetRefs(targets: TargetWriteData[]): Promise<TargetRefs> {
    const deptIds = [...new Set(targets.filter((t) => t.targetType === 'DEPT' && t.deptId).map((t) => t.deptId!))];
    const positionIds = [...new Set(targets.filter((t) => t.targetType === 'POSITION' && t.positionId).map((t) => t.positionId!))];
    const employeeIds = [...new Set(targets.filter((t) => t.targetType === 'EMPLOYEE' && t.employeeId).map((t) => t.employeeId!))];

    const [depts, positions, employees] = await Promise.all([
      deptIds.length
        ? this.prisma.dept.findMany({
            where: { id: { in: deptIds }, deletedAt: null, status: 1 },
            select: { id: true, path: true, nameZh: true },
          })
        : Promise.resolve([] as TargetRefs['depts']),
      positionIds.length
        ? this.prisma.position.findMany({
            where: { id: { in: positionIds }, status: 1 },
            select: { id: true, nameZh: true },
          })
        : Promise.resolve([] as TargetRefs['positions']),
      employeeIds.length
        ? this.prisma.employee.findMany({
            where: { id: { in: employeeIds }, deletedAt: null },
            select: {
              id: true,
              employeeNo: true,
              displayName: true,
              employmentStatus: true,
              deptId: true,
            },
          })
        : Promise.resolve([] as TargetRefs['employees']),
    ]);
    return { depts, positions, employees };
  }

  /** 按部门子树圈在职人员（Dept.path 前缀查询，rule.md §4.3） */
  async employeesUnderDeptPaths(paths: string[]): Promise<EmployeePick[]> {
    if (paths.length === 0) return [];
    return this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: 'ACTIVE',
        dept: { deletedAt: null, OR: paths.map((path) => ({ path: { startsWith: path } })) },
      },
      select: employeePickSelect,
    });
  }

  async employeesByPositions(positionIds: string[]): Promise<EmployeePick[]> {
    if (positionIds.length === 0) return [];
    return this.prisma.employee.findMany({
      where: { deletedAt: null, employmentStatus: 'ACTIVE', positionId: { in: positionIds } },
      select: employeePickSelect,
    });
  }

  async employeesByIds(ids: string[]): Promise<EmployeePick[]> {
    if (ids.length === 0) return [];
    return this.prisma.employee.findMany({
      where: { id: { in: ids }, deletedAt: null, employmentStatus: 'ACTIVE' },
      select: employeePickSelect,
    });
  }

  /** 参与人分页：按工号/姓名/部门关键字过滤 */
  async participants(taskId: string, keyword: string | undefined, skip: number, take: number) {
    const where: Prisma.ExamTaskParticipantWhereInput = {
      taskId,
      ...(keyword
        ? {
            employee: {
              is: {
                OR: [
                  { employeeNo: { contains: keyword } },
                  { displayName: { contains: keyword } },
                  { nameZh: { contains: keyword } },
                  { nameVi: { contains: keyword } },
                ],
              },
            },
          }
        : {}),
    };
    return this.prisma.$transaction([
      this.prisma.examTaskParticipant.findMany({
        where,
        select: {
          employeeId: true,
          sourceType: true,
          attemptCount: true,
          employee: {
            select: {
              employeeNo: true,
              displayName: true,
              positionName: true,
              dept: { select: { nameZh: true } },
            },
          },
        },
        orderBy: [{ employee: { employeeNo: 'asc' } }],
        skip,
        take,
      }),
      this.prisma.examTaskParticipant.count({ where }),
    ]);
  }

  /** 新建：目标与参与人快照随任务一次写入 */
  create(data: TaskWriteData, targets: TargetWriteData[], participants: ParticipantWriteData[], userId: string | null) {
    return this.prisma.examTask.create({
      data: {
        ...data,
        createdBy: userId,
        updatedBy: userId,
        targets: { create: targets.map((t) => this.toTargetData(t)) },
        participants: {
          create: participants.map((p) => ({
            employeeId: p.employeeId,
            sourceType: p.sourceType,
            sourceTargetId: p.sourceTargetId ?? null,
          })),
        },
      },
      include: taskDetailInclude,
    });
  }

  /** 覆盖式更新（仅草稿）：先抢版本号，目标与参与人先清后建 */
  async replace(
    id: string,
    version: number,
    data: TaskWriteData,
    targets: TargetWriteData[],
    participants: ParticipantWriteData[],
    userId: string | null,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.examTask.updateMany({
        where: { id, version, deletedAt: null, status: 'DRAFT' },
        data: { ...data, updatedBy: userId, version: { increment: 1 } },
      });
      if (updated.count !== 1) return false;

      await tx.examTaskTarget.deleteMany({ where: { taskId: id } });
      await tx.examTaskParticipant.deleteMany({ where: { taskId: id } });
      if (targets.length > 0) {
        await tx.examTaskTarget.createMany({
          data: targets.map((t) => ({ taskId: id, ...this.toTargetData(t) })),
        });
      }
      if (participants.length > 0) {
        await tx.examTaskParticipant.createMany({
          data: participants.map((p) => ({
            taskId: id,
            employeeId: p.employeeId,
            sourceType: p.sourceType,
            sourceTargetId: p.sourceTargetId ?? null,
          })),
        });
      }
      return true;
    });
  }

  /** 发布前重算参与人快照（目标与时间窗固定后再圈一次人） */
  async replaceParticipants(taskId: string, participants: ParticipantWriteData[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.examTaskParticipant.deleteMany({ where: { taskId } });
      if (participants.length > 0) {
        await tx.examTaskParticipant.createMany({
          data: participants.map((p) => ({
            taskId,
            employeeId: p.employeeId,
            sourceType: p.sourceType,
            sourceTargetId: p.sourceTargetId ?? null,
          })),
        });
      }
    });
  }

  /** 状态流转（发布 / 撤回 / 关闭），带版本号 */
  async setStatus(
    id: string,
    version: number,
    from: ExamTaskStatus[],
    to: ExamTaskStatus,
    userId: string | null,
  ): Promise<boolean> {
    const now = new Date();
    const res = await this.prisma.examTask.updateMany({
      where: { id, version, deletedAt: null, status: { in: from } },
      data: {
        status: to,
        publishedAt: to === 'PUBLISHED' ? now : undefined,
        closedAt: to === 'CLOSED' ? now : undefined,
        updatedBy: userId,
        version: { increment: 1 },
      },
    });
    return res.count === 1;
  }

  /** 软删（仅草稿），带版本号 */
  async softDelete(id: string, version: number, userId: string | null): Promise<boolean> {
    const res = await this.prisma.examTask.updateMany({
      where: { id, version, deletedAt: null, status: 'DRAFT' },
      data: { deletedAt: new Date(), updatedBy: userId, version: { increment: 1 } },
    });
    return res.count === 1;
  }

  private toTargetData(t: TargetWriteData) {
    return {
      targetType: t.targetType,
      deptId: t.targetType === 'DEPT' ? (t.deptId ?? null) : null,
      positionId: t.targetType === 'POSITION' ? (t.positionId ?? null) : null,
      employeeId: t.targetType === 'EMPLOYEE' ? (t.employeeId ?? null) : null,
    };
  }
}