/**
 * 考试下发演示数据 + 权限（M3-04，幂等）：
 * 1) 把 exam:task:read / exam:task:manage 两个权限码写入 permission 表；
 *    read 授予「已能查看试卷」的角色 + 车间主任（WORKSHOP_MANAGER），manage 授予「已能组卷」的角色 + 超级管理员；
 * 2) 三个演示任务：T-2026-0001 草稿（按车间）/ T-2026-0002 已发布（车间 + 岗位）/ T-2026-0003 已关闭（指定人）。
 * 部门、岗位、人员均按库内真实数据动态挑选，库内缺数据则跳过对应任务；同编号已存在则跳过，不覆盖已有改动。
 * 用法：cd apps/api && pnpm tsx prisma/seed-exam-task.ts
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient, type ExamTaskTargetKind } from '@prisma/client';
import { PERMISSIONS } from '@em/shared';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-exam-task.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-exam-task.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

/** 权限码写库 + 按锚点授权 */
async function seedPermissions(): Promise<void> {
  const codes = ['exam:task:read', 'exam:task:manage'];
  const defs = PERMISSIONS.filter((p) => codes.includes(p.code));
  for (const p of defs) {
    await prisma.permission.upsert({
      where: { code: p.code },
      update: {
        nameZh: p.nameZh,
        nameVi: p.nameVi,
        nameEn: p.nameEn,
        module: p.module,
        type: p.type as never,
        parentCode: p.parentCode ?? null,
        routePath: p.routePath ?? null,
        icon: p.icon ?? null,
        sortOrder: p.sortOrder,
      },
      create: {
        id: randomUUID(),
        code: p.code,
        nameZh: p.nameZh,
        nameVi: p.nameVi,
        nameEn: p.nameEn,
        module: p.module,
        type: p.type as never,
        parentCode: p.parentCode ?? null,
        routePath: p.routePath ?? null,
        icon: p.icon ?? null,
        sortOrder: p.sortOrder,
      },
    });
  }

  /** 按锚点权限找到已授权的角色 id */
  const rolesWith = async (anchorCode: string, roleCodes: string[]): Promise<Set<string>> => {
    const ids = new Set<string>();
    const anchor = await prisma.permission.findUnique({ where: { code: anchorCode } });
    if (anchor) {
      const rows = await prisma.rolePermission.findMany({
        where: { permissionId: anchor.id },
        select: { roleId: true },
      });
      rows.forEach((r) => ids.add(r.roleId));
    }
    const roles = await prisma.role.findMany({ where: { code: { in: roleCodes } }, select: { id: true } });
    roles.forEach((r) => ids.add(r.id));
    return ids;
  };

  const readRoles = await rolesWith('exam:paper:read', ['WORKSHOP_MANAGER', 'SUPER_ADMIN']);
  const manageRoles = await rolesWith('exam:paper:manage', ['SUPER_ADMIN']);
  const perms = await prisma.permission.findMany({ where: { code: { in: codes } } });
  const permId = (code: string): string | undefined => perms.find((p) => p.code === code)?.id;

  const readId = permId('exam:task:read');
  const manageId = permId('exam:task:manage');
  const rows: Array<{ roleId: string; permissionId: string }> = [];
  if (readId) [...readRoles].forEach((roleId) => rows.push({ roleId, permissionId: readId }));
  if (manageId) [...manageRoles].forEach((roleId) => rows.push({ roleId, permissionId: manageId }));
  if (rows.length === 0) {
    console.log('  未找到可授权角色，跳过授权');
    return;
  }
  await prisma.rolePermission.createMany({ data: rows, skipDuplicates: true });
  console.log(`  权限已授予：read ${readRoles.size} 个角色 / manage ${manageRoles.size} 个角色`);
}

interface TargetRow {
  targetType: ExamTaskTargetKind;
  deptId?: string | null;
  positionId?: string | null;
  employeeId?: string | null;
}

/** 按目标圈在职人员（与接口同口径：Dept.path 子树 + 岗位 + 指定人，去重先到先得） */
async function resolveParticipants(
  targets: TargetRow[],
): Promise<Array<{ employeeId: string; sourceType: ExamTaskTargetKind; sourceTargetId: string | null }>> {
  const deptIds = targets.filter((t) => t.targetType === 'DEPT' && t.deptId).map((t) => t.deptId!);
  const positionIds = targets.filter((t) => t.targetType === 'POSITION' && t.positionId).map((t) => t.positionId!);
  const employeeIds = targets.filter((t) => t.targetType === 'EMPLOYEE' && t.employeeId).map((t) => t.employeeId!);

  const select = { id: true, deptId: true, positionId: true, dept: { select: { path: true } } } as const;
  const depts = deptIds.length
    ? await prisma.dept.findMany({ where: { id: { in: deptIds } }, select: { id: true, path: true } })
    : [];
  const [byDept, byPosition, byEmployee] = await Promise.all([
    depts.length
      ? prisma.employee.findMany({
          where: {
            deletedAt: null,
            employmentStatus: 'ACTIVE',
            dept: { OR: depts.map((d) => ({ path: { startsWith: d.path } })) },
          },
          select,
        })
      : [],
    positionIds.length
      ? prisma.employee.findMany({
          where: { deletedAt: null, employmentStatus: 'ACTIVE', positionId: { in: positionIds } },
          select,
        })
      : [],
    employeeIds.length
      ? prisma.employee.findMany({
          where: { id: { in: employeeIds }, deletedAt: null, employmentStatus: 'ACTIVE' },
          select,
        })
      : [],
  ]);

  const result = new Map<string, { employeeId: string; sourceType: ExamTaskTargetKind; sourceTargetId: string | null }>();
  for (const t of targets.filter((x) => x.targetType === 'EMPLOYEE')) {
    const row = byEmployee.find((e) => e.id === t.employeeId);
    if (row) result.set(row.id, { employeeId: row.id, sourceType: 'EMPLOYEE', sourceTargetId: t.employeeId ?? null });
  }
  for (const t of targets.filter((x) => x.targetType === 'POSITION')) {
    byPosition
      .filter((e) => e.positionId === t.positionId)
      .forEach((e) => {
        if (!result.has(e.id)) {
          result.set(e.id, { employeeId: e.id, sourceType: 'POSITION', sourceTargetId: t.positionId ?? null });
        }
      });
  }
  for (const t of targets.filter((x) => x.targetType === 'DEPT')) {
    const dept = depts.find((d) => d.id === t.deptId);
    if (!dept) continue;
    byDept
      .filter((e) => e.dept?.path?.startsWith(dept.path))
      .forEach((e) => {
        if (!result.has(e.id)) result.set(e.id, { employeeId: e.id, sourceType: 'DEPT', sourceTargetId: dept.id });
      });
  }
  return [...result.values()];
}

async function seedTasks(): Promise<void> {
  const paperManual = await prisma.examPaper.findFirst({ where: { code: 'P-2026-0001', deletedAt: null } });
  const paperRandom = await prisma.examPaper.findFirst({ where: { code: 'P-2026-0002', deletedAt: null } });
  if (!paperManual && !paperRandom) {
    console.log('  未找到演示试卷（P-2026-0001/P-2026-0002），跳过演示任务；请先跑 seed-exam-paper.ts');
    return;
  }

  const workshop = await prisma.dept.findFirst({
    where: { deletedAt: null, type: 'WORKSHOP' },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, nameZh: true, nameVi: true, path: true },
  });
  const position = await prisma.position.findFirst({
    where: { status: 1 },
    orderBy: { code: 'asc' },
    select: { id: true, nameZh: true },
  });
  const twoEmployees = workshop
    ? await prisma.employee.findMany({
        where: { deletedAt: null, employmentStatus: 'ACTIVE', dept: { path: { startsWith: workshop.path } } },
        orderBy: { employeeNo: 'asc' },
        take: 2,
        select: { id: true, employeeNo: true, displayName: true },
      })
    : [];

  const plans: Array<{
    code: string;
    paperId: string | undefined;
    titleZh: string;
    titleVi: string;
    remark: string;
    startAt: Date;
    endAt: Date;
    maxAttempts: number;
    status: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
    targets: TargetRow[];
  }> = [];

  if (paperManual && workshop) {
    plans.push({
      code: 'T-2026-0001',
      paperId: paperManual.id,
      titleZh: `${workshop.nameZh}安全应知应会补考（草稿）`,
      titleVi: `Thi lại an toàn an toàn tại ${workshop.nameVi} (nháp)`,
      remark: '演示：按车间下发，草稿待修改时间窗后再发布。',
      startAt: new Date('2026-12-01T01:00:00.000Z'),
      endAt: new Date('2026-12-05T09:59:59.000Z'),
      maxAttempts: 2,
      status: 'DRAFT',
      targets: [{ targetType: 'DEPT', deptId: workshop.id }],
    });
  }
  if (paperRandom && workshop) {
    plans.push({
      code: 'T-2026-0002',
      paperId: paperRandom.id,
      titleZh: `${workshop.nameZh}季度技能考试（已下发）`,
      titleVi: `Kỳ thi kỹ năng quý ${workshop.nameVi} (đã giao)`,
      remark: '演示：车间 + 岗位两组目标，已发布，限作答 2 次。',
      startAt: new Date('2026-11-24T01:00:00.000Z'),
      endAt: new Date('2026-11-30T09:59:59.000Z'),
      maxAttempts: 2,
      status: 'PUBLISHED',
      targets: [
        { targetType: 'DEPT', deptId: workshop.id },
        ...(position ? [{ targetType: 'POSITION' as ExamTaskTargetKind, positionId: position.id }] : []),
      ],
    });
  }
  if (paperManual && twoEmployees.length > 0) {
    plans.push({
      code: 'T-2026-0003',
      paperId: paperManual.id,
      titleZh: '班组长专项抽考（已结束）',
      titleVi: 'Kiểm tra chuyên môn tổ trưởng (đã kết thúc)',
      remark: '演示：指定人下发，时间窗已过，任务已关闭。',
      startAt: new Date('2026-11-10T01:00:00.000Z'),
      endAt: new Date('2026-11-15T09:59:59.000Z'),
      maxAttempts: 1,
      status: 'CLOSED',
      targets: twoEmployees.map((e) => ({ targetType: 'EMPLOYEE' as ExamTaskTargetKind, employeeId: e.id })),
    });
  }

  if (plans.length === 0) {
    console.log('  库内缺少车间/试卷数据，跳过演示任务');
    return;
  }

  for (const plan of plans) {
    const exists = await prisma.examTask.findUnique({ where: { code: plan.code } });
    if (exists) {
      console.log(`  ${plan.code} 已存在，跳过`);
      continue;
    }
    const participants = await resolveParticipants(plan.targets);
    const created = await prisma.examTask.create({
      data: {
        code: plan.code,
        paperId: plan.paperId!,
        titleZh: plan.titleZh,
        titleVi: plan.titleVi,
        remark: plan.remark,
        startAt: plan.startAt,
        endAt: plan.endAt,
        maxAttempts: plan.maxAttempts,
        status: plan.status,
        publishedAt: plan.status === 'PUBLISHED' || plan.status === 'CLOSED' ? new Date() : null,
        closedAt: plan.status === 'CLOSED' ? new Date() : null,
        targets: { create: plan.targets.map((t) => ({ ...t })) },
        participants: {
          create: participants.map((p) => ({
            employeeId: p.employeeId,
            sourceType: p.sourceType,
            sourceTargetId: p.sourceTargetId,
          })),
        },
      },
      select: { code: true, status: true, _count: { select: { participants: true, targets: true } } },
    });
    console.log(
      `  ${created.code} 已创建：${created.status} / 目标 ${created._count.targets} / 参与人 ${created._count.participants}`,
    );
  }
}

async function main(): Promise<void> {
  console.log('[seed-exam-task] M3-04 考试下发演示数据');
  await seedPermissions();
  await seedTasks();
}

main()
  .catch((err) => {
    console.error('[seed-exam-task] 失败：', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());