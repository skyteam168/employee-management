import { Injectable } from '@nestjs/common';
import { ExamTaskTargetKind, Prisma, type ExamTaskStatus } from '@prisma/client';
import { ERRORS } from '@em/shared';
import type {
  ExamTaskDetail,
  ExamTaskListItem,
  ExamTaskParticipantItem,
  ExamTaskSummary,
  ExamTaskTargetItem,
  ExamTaskTargetPreviewResult,
  ExamTaskWindowState,
  PageResult,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import type { RequestAuth, ResolvedScope } from '../../core/context/auth-context';
import type {
  CreateExamTaskDto,
  ExamTaskParticipantQueryDto,
  ExamTaskQueryDto,
  ExamTaskTargetDto,
  UpdateExamTaskDto,
} from './dto/exam-task.dto';
import {
  ExamTaskRepository,
  buildTaskWhere,
  type ParticipantWriteData,
  type ResolvedParticipant,
  type TargetWriteData,
  type TaskDetailRow,
  type TaskRow,
  type TaskStateRow,
  type TaskWriteData,
} from './exam-task.repository';

const DEFAULT_PAGE_SIZE = 20;

/** 列表/详情的时间窗状态：按当前时间算，前端只负责显示 */
function windowStateOf(startAt: Date, endAt: Date, now = new Date()): ExamTaskWindowState {
  if (now < startAt) return 'NOT_STARTED';
  if (now > endAt) return 'ENDED';
  return 'ONGOING';
}

/** 目标摘要：首条目标名 + 目标总数，例如「缝制车间 等 3 个目标」 */
function targetSummaryOf(targets: TaskRow['targets'], total: number): string {
  if (total === 0) return '';
  const first = targets[0];
  const name = first?.dept?.nameZh ?? first?.position?.nameZh ?? first?.employee?.displayName ?? '';
  return total === 1 ? name : `${name} 等 ${total} 个目标`;
}

/**
 * 考试下发（M3-04）。
 * 口径：
 * 1) 只有 PUBLISHED 试卷可下发；时间窗 startAt < endAt，发布时 endAt 须晚于当前时间；
 * 2) 车间接目标按 Dept.path 子树圈在职人员（employmentStatus=ACTIVE），岗位/指定人按 id 圈人；
 * 3) maxAttempts 为作答次数上限（1–10），界面「重考次数」= maxAttempts − 1；
 * 4) 发布后目标与时间窗冻结（先撤回 DRAFT 才能改）；已开始的时间窗不可撤回，只能关闭；
 * 5) 数据范围：全量用户看全厂，其余用户按「目标部门 / 参与人部门 / 本人」过滤；非全量用户新建时目标须落在可见范围内。
 */
@Injectable()
export class ExamTaskService {
  constructor(
    private readonly repo: ExamTaskRepository,
    private readonly dataScope: DataScopeService,
  ) {}

  async list(query: ExamTaskQueryDto, auth: RequestAuth): Promise<PageResult<ExamTaskListItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const where = await this.buildWhere(query, auth);
    const [rows, total] = await this.repo.list(where, (page - 1) * pageSize, pageSize);
    const now = new Date();
    return { items: rows.map((row) => this.toListItem(row, now)), total, page, pageSize };
  }

  async summary(query: ExamTaskQueryDto, auth: RequestAuth): Promise<ExamTaskSummary> {
    const where = await this.buildWhere(query, auth);
    const now = new Date();
    const agg = await this.repo.summary(where, now);
    return {
      total: agg.total,
      draft: agg.draft,
      published: agg.published,
      closed: agg.closed,
      ongoing: agg.ongoing,
      upcoming: agg.upcoming,
      totalParticipants: agg.participants,
      avgMaxAttempts: Number(Number(agg.avg.maxAttempts ?? 0).toFixed(2)),
    };
  }

  nextCode(): Promise<string> {
    return this.repo.nextCode();
  }

  async detail(id: string, auth: RequestAuth): Promise<ExamTaskDetail> {
    const where = await this.buildWhere({}, auth);
    const row = await this.repo.findDetail(id);
    if (!row || !(await this.repo.existsVisible(id, where))) {
      throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `id=${id}`);
    }
    return this.toDetail(row);
  }

  async participants(
    id: string,
    query: ExamTaskParticipantQueryDto,
    auth: RequestAuth,
  ): Promise<PageResult<ExamTaskParticipantItem>> {
    const task = await this.assertVisible(id, auth);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const [rows, total] = await this.repo.participants(id, query.keyword, (page - 1) * pageSize, pageSize);
    const items: ExamTaskParticipantItem[] = rows.map((row) => ({
      employeeId: row.employeeId,
      employeeNo: row.employee.employeeNo,
      displayName: row.employee.displayName,
      deptName: row.employee.dept?.nameZh ?? null,
      positionName: row.employee.positionName ?? null,
      sourceType: row.sourceType,
      attemptCount: row.attemptCount,
      remainingAttempts: Math.max(0, task.maxAttempts - row.attemptCount),
    }));
    return { items, total, page, pageSize };
  }

  /** 试算圈人：不落库，供下发抽屉实时预览「会圈到多少人」 */
  async previewTargets(dto: { targets: ExamTaskTargetDto[] }, auth: RequestAuth): Promise<ExamTaskTargetPreviewResult> {
    const targets = this.toTargetData(dto.targets);
    const refs = await this.repo.targetRefs(targets);
    this.assertTargetRefs(targets, refs);
    this.assertTargetsInScope(auth.scope, targets, refs);
    const resolved = await this.resolveParticipants(targets, refs.depts);
    const bySource = { dept: 0, position: 0, employee: 0 };
    for (const item of resolved) {
      if (item.sourceType === 'DEPT') bySource.dept += 1;
      else if (item.sourceType === 'POSITION') bySource.position += 1;
      else bySource.employee += 1;
    }
    return {
      ok: resolved.length > 0,
      message: resolved.length === 0 ? ERRORS.EXAM_TASK_NO_PARTICIPANT.messageZh : undefined,
      total: resolved.length,
      bySource,
      samples: resolved.slice(0, 20).map((item) => ({
        employeeId: item.employeeId,
        employeeNo: item.employeeNo,
        displayName: item.displayName,
        deptName: item.deptName,
        positionName: item.positionName,
        sourceType: item.sourceType,
      })),
    };
  }

  async create(auth: RequestAuth, dto: CreateExamTaskDto): Promise<ExamTaskDetail> {
    this.assertTimeWindow(dto.startAt, dto.endAt);
    if (await this.repo.codeExists(dto.code)) {
      throw new BizException(ERRORS.EXAM_TASK_CODE_EXISTS, `code=${dto.code}`);
    }
    await this.assertPaperAssignable(dto.paperId);

    const targets = this.toTargetData(dto.targets);
    const refs = await this.repo.targetRefs(targets);
    this.assertTargetRefs(targets, refs);
    this.assertTargetsInScope(auth.scope, targets, refs);
    const resolved = await this.resolveParticipants(targets, refs.depts);
    if (resolved.length === 0) {
      throw new BizException(ERRORS.EXAM_TASK_NO_PARTICIPANT, `paperId=${dto.paperId}`);
    }

    const created = await this.repo.create(
      this.toWriteData(dto),
      targets,
      resolved.map((item) => this.toParticipantData(item)),
      auth.userId,
    );
    return this.toDetail(created);
  }

  async update(auth: RequestAuth, id: string, dto: UpdateExamTaskDto): Promise<ExamTaskDetail> {
    const task = await this.assertVisible(id, auth);
    if (task.status !== 'DRAFT') {
      throw new BizException(ERRORS.EXAM_TASK_STATUS_INVALID, `status=${task.status}`);
    }
    if (task.version !== dto.version) {
      throw new BizException(ERRORS.SYS_CONFLICT, `version=${dto.version}`);
    }
    this.assertTimeWindow(dto.startAt, dto.endAt);
    if (await this.repo.codeExists(dto.code, id)) {
      throw new BizException(ERRORS.EXAM_TASK_CODE_EXISTS, `code=${dto.code}`);
    }
    await this.assertPaperAssignable(dto.paperId);

    const targets = this.toTargetData(dto.targets);
    const refs = await this.repo.targetRefs(targets);
    this.assertTargetRefs(targets, refs);
    this.assertTargetsInScope(auth.scope, targets, refs);
    const resolved = await this.resolveParticipants(targets, refs.depts);
    if (resolved.length === 0) {
      throw new BizException(ERRORS.EXAM_TASK_NO_PARTICIPANT, `paperId=${dto.paperId}`);
    }

    const ok = await this.repo.replace(
      id,
      dto.version,
      this.toWriteData(dto),
      targets,
      resolved.map((item) => this.toParticipantData(item)),
      auth.userId,
    );
    if (!ok) throw new BizException(ERRORS.SYS_CONFLICT, `id=${id}`);
    return this.detail(id, auth);
  }

  /** 发布：校验时间窗与试卷有效性，目标冻结并重算参与人快照 */
  async publish(auth: RequestAuth, id: string, version: number): Promise<ExamTaskDetail> {
    const task = await this.assertVisible(id, auth);
    if (task.status !== 'DRAFT') {
      throw new BizException(ERRORS.EXAM_TASK_STATUS_INVALID, `status=${task.status}`);
    }
    if (task.version !== version) {
      throw new BizException(ERRORS.SYS_CONFLICT, `version=${version}`);
    }
    if (task.endAt.getTime() <= Date.now()) {
      throw new BizException(ERRORS.EXAM_TASK_TIME_INVALID, `endAt=${task.endAt.toISOString()}`);
    }
    await this.assertPaperAssignable(task.paperId);

    const targets: TargetWriteData[] = task.targets.map((t) => ({
      targetType: t.targetType,
      deptId: t.deptId,
      positionId: t.positionId,
      employeeId: t.employeeId,
    }));
    const refs = await this.repo.targetRefs(targets);
    this.assertTargetRefs(targets, refs);
    const resolved = await this.resolveParticipants(targets, refs.depts);
    if (resolved.length === 0) {
      throw new BizException(ERRORS.EXAM_TASK_NO_PARTICIPANT, `id=${id}`);
    }
    await this.repo.replaceParticipants(id, resolved.map((item) => this.toParticipantData(item)));

    const ok = await this.repo.setStatus(id, version, ['DRAFT'], 'PUBLISHED', auth.userId);
    if (!ok) throw new BizException(ERRORS.SYS_CONFLICT, `id=${id}`);
    return this.detail(id, auth);
  }

  /** 撤回：仅在开始时间之前允许（已开始只能关闭，避免考生作答中被改） */
  async withdraw(auth: RequestAuth, id: string, version: number): Promise<ExamTaskDetail> {
    const task = await this.assertVisible(id, auth);
    if (task.status !== 'PUBLISHED') {
      throw new BizException(ERRORS.EXAM_TASK_STATUS_INVALID, `status=${task.status}`);
    }
    if (task.version !== version) {
      throw new BizException(ERRORS.SYS_CONFLICT, `version=${version}`);
    }
    if (task.startAt.getTime() <= Date.now()) {
      throw new BizException(ERRORS.EXAM_TASK_STATUS_INVALID, `started=${task.startAt.toISOString()}`);
    }
    const ok = await this.repo.setStatus(id, version, ['PUBLISHED'], 'DRAFT', auth.userId);
    if (!ok) throw new BizException(ERRORS.SYS_CONFLICT, `id=${id}`);
    return this.detail(id, auth);
  }

  /** 关闭：已发布任务提前结束（终态） */
  async close(auth: RequestAuth, id: string, version: number): Promise<ExamTaskDetail> {
    const task = await this.assertVisible(id, auth);
    if (task.status !== 'PUBLISHED') {
      throw new BizException(ERRORS.EXAM_TASK_STATUS_INVALID, `status=${task.status}`);
    }
    if (task.version !== version) {
      throw new BizException(ERRORS.SYS_CONFLICT, `version=${version}`);
    }
    const ok = await this.repo.setStatus(id, version, ['PUBLISHED'], 'CLOSED', auth.userId);
    if (!ok) throw new BizException(ERRORS.SYS_CONFLICT, `id=${id}`);
    return this.detail(id, auth);
  }

  /** 软删：仅草稿可删 */
  async remove(auth: RequestAuth, id: string, version: number): Promise<{ id: string }> {
    const task = await this.assertVisible(id, auth);
    if (task.status !== 'DRAFT') {
      throw new BizException(ERRORS.EXAM_TASK_STATUS_INVALID, `status=${task.status}`);
    }
    if (task.version !== version) {
      throw new BizException(ERRORS.SYS_CONFLICT, `version=${version}`);
    }
    const ok = await this.repo.softDelete(id, version, auth.userId);
    if (!ok) throw new BizException(ERRORS.SYS_CONFLICT, `id=${id}`);
    return { id };
  }

  // ===================== 内部：口径与映射 =====================

  /** 数据范围 + 业务筛选合成 where */
  private async buildWhere(query: ExamTaskQueryDto, auth: RequestAuth): Promise<Prisma.ExamTaskWhereInput> {
    const staffWhere = buildTaskWhere({ keyword: query.keyword, status: query.status, window: query.window });
    const scopeWhere = this.scopeWhere(auth.scope);
    return scopeWhere ? { AND: [staffWhere, scopeWhere] } : staffWhere;
  }

  /**
   * 数据范围：非全量用户只看
   * ① 目标部门在可见范围内；② 参与人所在部门在可见范围内；③ 本人是参与人。
   */
  private scopeWhere(scope: ResolvedScope): Prisma.ExamTaskWhereInput | null {
    if (scope.all) return null;
    const or: Prisma.ExamTaskWhereInput[] = [];
    if (scope.deptIds.length > 0) {
      or.push({ targets: { some: { targetType: 'DEPT', deptId: { in: scope.deptIds } } } });
      or.push({ participants: { some: { employee: { is: { deptId: { in: scope.deptIds } } } } } });
    }
    if (scope.selfEmployeeId) {
      or.push({ participants: { some: { employeeId: scope.selfEmployeeId } } });
    }
    if (or.length === 0) return { id: { in: [] } };
    return { OR: or };
  }

  /** 单条记录是否落在 where 内（用 findFirst 复判，避免按 id 直接越权读取） */
  private async assertVisible(id: string, auth: RequestAuth): Promise<TaskStateRow> {
    const row = await this.repo.findById(id);
    if (!row) throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `id=${id}`);
    const where = await this.buildWhere({}, auth);
    if (!(await this.repo.existsVisible(id, where))) {
      throw new BizException(ERRORS.EXAM_TASK_NOT_FOUND, `id=${id}`);
    }
    return row;
  }

  private assertTimeWindow(startAt: string, endAt: string): void {
    const start = new Date(startAt);
    const end = new Date(endAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
      throw new BizException(ERRORS.EXAM_TASK_TIME_INVALID, `${startAt} ~ ${endAt}`);
    }
  }

  private async assertPaperAssignable(paperId: string): Promise<void> {
    const paper = await this.repo.paperForAssign(paperId);
    if (!paper) throw new BizException(ERRORS.EXAM_PAPER_NOT_FOUND, `paperId=${paperId}`);
    if (paper.status !== 'PUBLISHED') {
      throw new BizException(ERRORS.EXAM_TASK_PAPER_NOT_PUBLISHED, `status=${paper.status}`);
    }
  }

  /** 目标 id 与 targetType 一致性、存在性、重复性 */
  private assertTargetRefs(
    targets: TargetWriteData[],
    refs: Awaited<ReturnType<ExamTaskRepository['targetRefs']>>,
  ): void {
    const seen = new Set<string>();
    for (const target of targets) {
      const key = target.targetType === 'DEPT'
        ? `DEPT:${target.deptId}`
        : target.targetType === 'POSITION'
          ? `POSITION:${target.positionId}`
          : `EMPLOYEE:${target.employeeId}`;
      if (seen.has(key)) {
        throw new BizException(ERRORS.EXAM_TASK_TARGET_INVALID, `duplicate=${key}`);
      }
      seen.add(key);
      if (target.targetType === 'DEPT') {
        if (!target.deptId || !refs.depts.some((d) => d.id === target.deptId)) {
          throw new BizException(ERRORS.EXAM_TASK_TARGET_INVALID, `deptId=${target.deptId}`);
        }
      } else if (target.targetType === 'POSITION') {
        if (!target.positionId || !refs.positions.some((p) => p.id === target.positionId)) {
          throw new BizException(ERRORS.EXAM_TASK_TARGET_INVALID, `positionId=${target.positionId}`);
        }
      } else if (!target.employeeId || !refs.employees.some((e) => e.id === target.employeeId)) {
        throw new BizException(ERRORS.EXAM_TASK_TARGET_INVALID, `employeeId=${target.employeeId}`);
      }
    }
  }

  /** 非全量用户：目标须落在自己的可见范围内 */
  private assertTargetsInScope(
    scope: ResolvedScope,
    targets: TargetWriteData[],
    refs: Awaited<ReturnType<ExamTaskRepository['targetRefs']>>,
  ): void {
    if (scope.all) return;
    const deptIds = new Set(scope.deptIds);
    for (const target of targets) {
      if (target.targetType === 'DEPT') {
        if (!target.deptId || !deptIds.has(target.deptId)) {
          throw new BizException(ERRORS.EXAM_TASK_TARGET_INVALID, `out-of-scope dept=${target.deptId}`);
        }
      } else if (target.targetType === 'EMPLOYEE') {
        const employee = refs.employees.find((e) => e.id === target.employeeId);
        if (!employee || (!deptIds.has(employee.deptId) && employee.id !== scope.selfEmployeeId)) {
          throw new BizException(ERRORS.EXAM_TASK_TARGET_INVALID, `out-of-scope employee=${target.employeeId}`);
        }
      }
    }
  }

  /** 按目标圈在职人员，去重后先到先得（指定人 > 岗位 > 部门由前端目标顺序决定） */
  private async resolveParticipants(
    targets: TargetWriteData[],
    depts: Awaited<ReturnType<ExamTaskRepository['targetRefs']>>['depts'],
  ): Promise<ResolvedParticipant[]> {
    const deptTargets = targets.filter((t) => t.targetType === 'DEPT');
    const positionTargets = targets.filter((t) => t.targetType === 'POSITION');
    const employeeTargets = targets.filter((t) => t.targetType === 'EMPLOYEE');

    const [byDept, byPosition, byEmployee] = await Promise.all([
      this.repo.employeesUnderDeptPaths(deptTargets.map((t) => depts.find((d) => d.id === t.deptId)?.path ?? '').filter(Boolean)),
      this.repo.employeesByPositions(positionTargets.map((t) => t.positionId!).filter(Boolean)),
      this.repo.employeesByIds(employeeTargets.map((t) => t.employeeId!).filter(Boolean)),
    ]);

    const result = new Map<string, ResolvedParticipant>();
    const push = (
      employee: (typeof byDept)[number],
      sourceType: ExamTaskTargetKind,
      sourceTargetId: string | null,
    ): void => {
      if (result.has(employee.id)) return;
      result.set(employee.id, {
        employeeId: employee.id,
        employeeNo: employee.employeeNo,
        displayName: employee.displayName,
        deptName: employee.dept?.nameZh ?? null,
        positionName: employee.positionName ?? null,
        sourceType,
        sourceTargetId,
      });
    };

    for (const target of employeeTargets) {
      const employee = byEmployee.find((e) => e.id === target.employeeId);
      if (employee) push(employee, 'EMPLOYEE', target.employeeId ?? null);
    }
    for (const target of positionTargets) {
      for (const employee of byPosition) {
        if (employee.positionId === target.positionId) push(employee, 'POSITION', target.positionId ?? null);
      }
    }
    for (const target of deptTargets) {
      const dept = depts.find((d) => d.id === target.deptId);
      if (!dept) continue;
      for (const employee of byDept) {
        // 子树归属按 Dept.path 前缀判定（与 repo 查询同一口径）
        if (employee.dept?.path?.startsWith(dept.path)) push(employee, 'DEPT', dept.id);
      }
    }
    return [...result.values()];
  }

  private toTargetData(targets: ExamTaskTargetDto[]): TargetWriteData[] {
    return targets.map((t) => ({
      targetType: t.targetType as ExamTaskTargetKind,
      deptId: t.targetType === 'DEPT' ? t.deptId ?? null : null,
      positionId: t.targetType === 'POSITION' ? t.positionId ?? null : null,
      employeeId: t.targetType === 'EMPLOYEE' ? t.employeeId ?? null : null,
    }));
  }

  private toWriteData(dto: CreateExamTaskDto): TaskWriteData {
    return {
      code: dto.code,
      paperId: dto.paperId,
      titleZh: dto.titleZh,
      titleVi: dto.titleVi,
      titleEn: dto.titleEn ?? null,
      remark: dto.remark ?? null,
      startAt: new Date(dto.startAt),
      endAt: new Date(dto.endAt),
      maxAttempts: dto.maxAttempts,
      shuffleQuestions: dto.shuffleQuestions ?? true,
      shuffleOptions: dto.shuffleOptions ?? true,
    };
  }

  private toParticipantData(item: ResolvedParticipant): ParticipantWriteData {
    return {
      employeeId: item.employeeId,
      sourceType: item.sourceType,
      sourceTargetId: item.sourceTargetId,
    };
  }

  private toListItem(row: TaskRow, now: Date): ExamTaskListItem {
    const participantCount = row._count.participants;
    const targetCount = row._count.targets;
    return {
      id: row.id,
      code: row.code,
      paperId: row.paper.id,
      paperCode: row.paper.code,
      paperTitleZh: row.paper.titleZh,
      paperTitleVi: row.paper.titleVi,
      paperTotalScore: Number(row.paper.totalScore),
      paperPassScore: Number(row.paper.passScore),
      paperDurationMinutes: row.paper.durationMinutes,
      titleZh: row.titleZh,
      titleVi: row.titleVi,
      titleEn: row.titleEn,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      maxAttempts: row.maxAttempts,
      shuffleQuestions: row.shuffleQuestions,
      shuffleOptions: row.shuffleOptions,
      retakeCount: Math.max(0, row.maxAttempts - 1),
      status: row.status,
      windowState: windowStateOf(row.startAt, row.endAt, now),
      participantCount,
      targetSummary: targetSummaryOf(row.targets, targetCount),
      version: row.version,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDetail(row: TaskDetailRow): ExamTaskDetail {
    const now = new Date();
    const base = this.toListItem(
      {
        ...row,
        paper: { ...row.paper, totalScore: row.paper.totalScore, passScore: row.paper.passScore },
        _count: { participants: row._count.participants, targets: row.targets.length },
      } as unknown as TaskRow,
      now,
    );
    const targets: ExamTaskTargetItem[] = row.targets.map((t) => ({
      id: t.id,
      targetType: t.targetType,
      deptId: t.deptId,
      deptName: t.dept?.nameZh ?? null,
      positionId: t.positionId,
      positionName: t.position?.nameZh ?? null,
      employeeId: t.employeeId,
      employeeName: t.employee?.displayName ?? null,
      employeeNo: t.employee?.employeeNo ?? null,
    }));
    return {
      ...base,
      remark: row.remark,
      paperQuestionCount: row.paper._count.questions,
      createdAt: row.createdAt.toISOString(),
      targets,
    };
  }
}