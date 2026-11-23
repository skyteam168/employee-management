import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Dept, DeptType, Prisma } from '@prisma/client';
import { ERRORS, type DeptNode } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { AuditService } from '../../core/audit/audit.service';
import type { RequestAuth } from '../../core/context/auth-context';
import { DeptRepository } from './dept.repository';
import type { CreateDeptDto, UpdateDeptDto } from './dto/dept.dto';

/**
 * 组织层级规则：每级只能往下放一级（工厂 → 车间 → 部门 → 班组）。
 * 前端只做交互提示，后端必须兜底，防止直调接口绕过（rule.md §4）。
 */
const CHILD_TYPES: Record<DeptType, DeptType[]> = {
  [DeptType.FACTORY]: [DeptType.WORKSHOP, DeptType.DEPARTMENT],
  [DeptType.WORKSHOP]: [DeptType.DEPARTMENT, DeptType.TEAM],
  [DeptType.DEPARTMENT]: [DeptType.TEAM],
  [DeptType.TEAM]: [],
};

/**
 * 组织用例（M0-15）。path 形如 /rootId/workshopId/，数据范围按前缀判子树（rule.md §4.3）。
 */
@Injectable()
export class DeptService {
  constructor(
    private readonly repo: DeptRepository,
    private readonly auditService: AuditService,
  ) {}

  async tree(auth: RequestAuth): Promise<DeptNode[]> {
    const visibleIds = auth.scope.all ? null : auth.scope.deptIds;
    const depts = await this.repo.findVisible(visibleIds);
    const counts = await this.repo.countEmployeesGrouped(depts.map((d) => d.id));
    const countMap = new Map(counts.map((c) => [c.deptId, c._count._all]));

    const nodes = new Map<string, DeptNode>();
    for (const dept of depts) {
      nodes.set(dept.id, {
        id: dept.id,
        parentId: dept.parentId,
        code: dept.code,
        nameZh: dept.nameZh,
        nameVi: dept.nameVi,
        nameEn: dept.nameEn,
        type: dept.type,
        path: dept.path,
        level: dept.level,
        sortOrder: dept.sortOrder,
        leaderEmployeeId: dept.leaderEmployeeId,
        status: dept.status,
        employeeCount: countMap.get(dept.id) ?? 0,
        children: [],
      });
    }

    const roots: DeptNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined;
      if (parent) parent.children?.push(node);
      else roots.push(node);
    }
    return roots;
  }

  async flat(auth: RequestAuth): Promise<Dept[]> {
    return this.repo.findVisible(auth.scope.all ? null : auth.scope.deptIds);
  }

  async detail(id: string): Promise<Dept> {
    const dept = await this.repo.findById(id);
    if (!dept) throw new BizException(ERRORS.ORG_NOT_FOUND);
    return dept;
  }

  async create(dto: CreateDeptDto, auth: RequestAuth): Promise<Dept> {
    if (await this.repo.findByCode(dto.code)) {
      throw new BizException(ERRORS.SYS_CONFLICT, `dept code ${dto.code} exists`);
    }
    if (!auth.scope.all && dto.parentId && !auth.scope.deptIds.includes(dto.parentId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'parent dept out of data scope');
    }

    const id = randomUUID();
    let path = `/${id}/`;
    let level = 1;
    let parent: Dept | null = null;
    if (dto.parentId) {
      parent = await this.deptOrThrow(dto.parentId);
      path = `${parent.path}${id}/`;
      level = parent.level + 1;
    }
    this.assertTypeRule(parent?.type ?? null, dto.type);

    const created = await this.repo.create({
      id,
      parentId: dto.parentId ?? null,
      code: dto.code,
      nameZh: dto.nameZh,
      nameVi: dto.nameVi,
      nameEn: dto.nameEn ?? null,
      type: dto.type,
      path,
      level,
      sortOrder: dto.sortOrder ?? 0,
      leaderEmployeeId: dto.leaderEmployeeId ?? null,
      status: dto.status ?? 1,
    });

    await this.auditService.write({
      module: 'dept',
      action: 'create',
      targetType: 'dept',
      targetId: created.id,
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload: { code: created.code, nameZh: created.nameZh },
    });
    return created;
  }

  async update(id: string, dto: UpdateDeptDto, auth: RequestAuth): Promise<Dept> {
    const current = await this.deptOrThrow(id);
    if (!auth.scope.all && !auth.scope.deptIds.includes(id)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'dept out of data scope');
    }

    const data: Prisma.DeptUncheckedUpdateInput = {
      nameZh: dto.nameZh,
      nameVi: dto.nameVi,
      nameEn: dto.nameEn,
      type: dto.type,
      sortOrder: dto.sortOrder,
      status: dto.status,
    };
    if (dto.clearLeader) data.leaderEmployeeId = null;
    else if (dto.leaderEmployeeId) data.leaderEmployeeId = dto.leaderEmployeeId;

    let parentChanged = false;
    let newPath = current.path;
    let levelDelta = 0;
    /** 变更后的上级类型；null 表示顶级（只允许工厂） */
    let nextParentType: DeptType | null = null;
    if (current.parentId) {
      nextParentType = (await this.repo.findById(current.parentId))?.type ?? null;
    }

    if (dto.parentId !== undefined && dto.parentId !== current.parentId) {
      if (dto.parentId === id) throw new BizException(ERRORS.ORG_CYCLE);
      if (dto.parentId) {
        const parent = await this.deptOrThrow(dto.parentId);
        if (parent.path.startsWith(current.path)) throw new BizException(ERRORS.ORG_CYCLE);
        if (!auth.scope.all && !auth.scope.deptIds.includes(parent.id)) {
          throw new BizException(ERRORS.AUTH_FORBIDDEN, 'parent dept out of data scope');
        }
        newPath = `${parent.path}${current.id}/`;
        levelDelta = parent.level + 1 - current.level;
        nextParentType = parent.type;
      } else {
        newPath = `/${current.id}/`;
        levelDelta = 1 - current.level;
        nextParentType = null;
      }
      parentChanged = true;
      data.parentId = dto.parentId ?? null;
      data.path = newPath;
      data.level = current.level + levelDelta;
    }
    this.assertTypeRule(nextParentType, dto.type ?? current.type);

    const updated = await this.repo.update(id, data);
    if (parentChanged) {
      // 先更新自身路径，再级联子树（子查询基于旧前缀，需在事务前抓取）
      await this.repo.cascadePath(current.path, newPath, levelDelta);
    }

    await this.auditService.write({
      module: 'dept',
      action: 'update',
      targetType: 'dept',
      targetId: id,
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload: dto as unknown as Record<string, unknown>,
    });
    return updated;
  }

  /** 校验上下级类型：顶级只能是工厂，其余逐级下放 */
  private assertTypeRule(parentType: DeptType | null, childType: DeptType): void {
    const allowed = parentType ? CHILD_TYPES[parentType] : [DeptType.FACTORY];
    if (!allowed.includes(childType)) {
      throw new BizException(
        ERRORS.SYS_VALIDATION_FAILED,
        `${parentType ?? 'TOP'} -> ${childType} is not allowed`,
      );
    }
  }

  async remove(id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    const dept = await this.deptOrThrow(id);
    if (!auth.scope.all && !auth.scope.deptIds.includes(id)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'dept out of data scope');
    }
    if ((await this.repo.countChildren(id)) > 0) throw new BizException(ERRORS.ORG_HAS_CHILDREN);
    if ((await this.repo.countEmployees(id)) > 0) throw new BizException(ERRORS.ORG_HAS_EMPLOYEES);

    await this.repo.softDelete(id);
    await this.auditService.write({
      module: 'dept',
      action: 'delete',
      targetType: 'dept',
      targetId: id,
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload: { code: dept.code },
    });
    return { deleted: true };
  }

  /**
   * 员工归属推导：从 path 解析出车间/部门/班组 id 冗余列。
   * EmployeeService 调用本方法，避免其直接访问组织表。
   */
  async resolveLineage(deptId: string): Promise<{
    dept: Dept;
    workshopId: string | null;
    departmentId: string | null;
    teamId: string | null;
  }> {
    const dept = await this.deptOrThrow(deptId);
    const pathIds = dept.path.split('/').filter(Boolean);
    const ancestors = await this.repo.findByIds(pathIds);
    return {
      dept,
      workshopId: ancestors.find((d) => d.type === 'WORKSHOP')?.id ?? null,
      departmentId: ancestors.find((d) => d.type === 'DEPARTMENT')?.id ?? null,
      teamId: ancestors.find((d) => d.type === 'TEAM')?.id ?? null,
    };
  }

  private async deptOrThrow(id: string): Promise<Dept> {
    const dept = await this.repo.findById(id);
    if (!dept) throw new BizException(ERRORS.ORG_NOT_FOUND);
    return dept;
  }
}