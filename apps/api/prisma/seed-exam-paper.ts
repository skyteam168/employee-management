/**
 * 组卷演示数据 + 权限（M3-03，幂等）：
 * 1) 把 exam:paper:read / manage / publish 三个权限码写入 permission 表并授予 ADMIN 角色；
 * 2) 演示两张试卷：P-2026-0001（手动组卷，5 道已发布题）、P-2026-0002（随机规则：单选 5 / 判断 3 / 简答 2）。
 * 已存在同编号则跳过，不覆盖已有改动。
 * 用法：cd apps/api && pnpm tsx prisma/seed-exam-paper.ts
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient, type ExamQuestionType } from '@prisma/client';
import { PERMISSIONS } from '@em/shared';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-exam-paper.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-exam-paper.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();
const round2 = (n: number): number => Number(n.toFixed(2));

async function seedPermissions(): Promise<void> {
  const codes = ['exam:paper:read', 'exam:paper:manage', 'exam:paper:publish'];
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

  // 授权口径：已拥有「题库管理」权限的角色，同步获得组卷三码（超管按全量另授）
  const anchor = await prisma.permission.findUnique({ where: { code: 'exam:question:manage' } });
  const roleIds = new Set<string>();
  if (anchor) {
    const rows = await prisma.rolePermission.findMany({
      where: { permissionId: anchor.id },
      select: { roleId: true },
    });
    rows.forEach((r) => roleIds.add(r.roleId));
  }
  const superAdmin = await prisma.role.findUnique({ where: { code: 'SUPER_ADMIN' } });
  if (superAdmin) roleIds.add(superAdmin.id);
  if (roleIds.size === 0) {
    console.log('  未找到题库管理角色，跳过授权');
    return;
  }
  const perms = await prisma.permission.findMany({ where: { code: { in: codes } } });
  await prisma.rolePermission.createMany({
    data: [...roleIds].flatMap((roleId) =>
      perms.map((p) => ({ roleId, permissionId: p.id })),
    ),
    skipDuplicates: true,
  });
  console.log(
    `  权限：${defs.map((p) => p.code).join(', ')} 已授权 ${roleIds.size} 个角色（${perms.length} 个权限码）`,
  );
}

async function seedPapers(): Promise<void> {
  const published = await prisma.examQuestion.findMany({
    where: { deletedAt: null, status: 'PUBLISHED' },
    select: {
      id: true,
      code: true,
      type: true,
      difficulty: true,
      score: true,
      knowledgePoints: { select: { knowledgePointId: true } },
    },
    orderBy: { code: 'asc' },
  });
  if (published.length === 0) {
    console.log('  已发布题目为 0，跳过演示试卷（先跑 seed-exam-question.ts 并发布题目）');
    return;
  }

  const exists = await prisma.examPaper.findUnique({ where: { code: 'P-2026-0001' } });
  if (!exists) {
    const picked = published.slice(0, Math.min(5, published.length));
    const total = round2(picked.reduce((sum, q) => sum + Number(q.score), 0));
    await prisma.examPaper.create({
      data: {
        code: 'P-2026-0001',
        titleZh: '缝纫工基础技能测评（手动组卷）',
        titleVi: 'Đánh giá kỹ năng cơ bản thợ may (chọn thủ công)',
        titleEn: 'Sewing operator basic skill assessment (manual)',
        remark: '演示卷：手动挑选 5 道已发布题，按卷内分值合计 60% 为及格线。',
        mode: 'MANUAL',
        totalScore: total,
        passScore: round2(total * 0.6),
        durationMinutes: 60,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        questions: {
          create: picked.map((q, index) => ({
            questionId: q.id,
            score: q.score,
            sortOrder: index + 1,
          })),
        },
      },
    });
    console.log(`  P-2026-0001 已创建：${picked.length} 题 / 总分 ${total}`);
  } else {
    console.log('  P-2026-0001 已存在，跳过');
  }

  const existsRandom = await prisma.examPaper.findUnique({ where: { code: 'P-2026-0002' } });
  if (!existsRandom) {
    const byType = (type: string) => published.filter((q) => q.type === type);
    const rulePlans = [
      { type: 'SINGLE_CHOICE', count: 5, score: 5 },
      { type: 'TRUE_FALSE', count: 3, score: 4 },
      { type: 'SHORT_ANSWER', count: 2, score: 10 },
    ]
      .map((plan) => ({ ...plan, available: byType(plan.type).length }))
      .filter((plan) => plan.available > 0)
      .map((plan) => ({ ...plan, count: Math.min(plan.count, plan.available) }));
    if (rulePlans.length === 0) {
      console.log('  无可用题型，跳过随机演示卷');
      return;
    }
    const used = new Set<string>();
    const questions: Array<{ questionId: string; score: number; sortOrder: number }> = [];
    const rules: Array<{ type: ExamQuestionType; count: number; score: number; sortOrder: number }> = [];
    let total = 0;
    rulePlans.forEach((plan, index) => {
      const take = byType(plan.type)
        .filter((q) => !used.has(q.id))
        .slice(0, plan.count);
      take.forEach((q) => {
        used.add(q.id);
        total += plan.score;
        questions.push({ questionId: q.id, score: plan.score, sortOrder: questions.length + 1 });
      });
      rules.push({ type: plan.type as ExamQuestionType, count: take.length, score: plan.score, sortOrder: index + 1 });
    });
    await prisma.examPaper.create({
      data: {
        code: 'P-2026-0002',
        titleZh: '缝制车间季度考试（随机组卷）',
        titleVi: 'Kỳ thi quý xưởng may (tạo ngẫu nhiên)',
        mode: 'RANDOM',
        remark: '演示卷：按「单选 5 / 判断 3 / 简答 2」规则抽题，规则保留可重抽。',
        totalScore: round2(total),
        passScore: round2(total * 0.6),
        durationMinutes: 90,
        rules: { create: rules },
        questions: { create: questions },
      },
    });
    console.log(`  P-2026-0002 已创建：${questions.length} 题 / 总分 ${round2(total)} / ${rules.length} 条规则`);
  } else {
    console.log('  P-2026-0002 已存在，跳过');
  }
}

async function main(): Promise<void> {
  console.log('--- M3-03 组卷种子 ---');
  await seedPermissions();
  await seedPapers();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());