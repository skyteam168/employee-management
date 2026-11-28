/**
 * 知识点标签 + 难度 + 审核发布演示数据（M3-02），幂等：
 * - 知识点按固定编号 KP-2026-001～006 upsert；
 * - 题目按 M3-01 的 Q-2026-0001～0009 回填难度、知识点，并把状态分布成
 *   已发布 5 / 待审核 2 / 已驳回 1 / 草稿 1，方便点验审核流转。
 * 用法：cd apps/api && npx tsx prisma/seed-exam-knowledge-point.ts
 * 只用演示数据，不动账号口令；生产环境不要执行。
 */
import { ExamQuestionDifficulty, ExamQuestionStatus, PrismaClient } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-exam-knowledge-point.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-exam-knowledge-point.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

interface KpSeed {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  description: string;
  sortOrder: number;
}

const KNOWLEDGE_POINTS: KpSeed[] = [
  { code: 'KP-2026-001', nameZh: '编织工艺', nameVi: 'Công nghệ dệt kim', nameEn: 'Knitting process', description: '飞织鞋面编织参数、针法与密度控制', sortOrder: 10 },
  { code: 'KP-2026-002', nameZh: '鞋面贴合', nameVi: 'Ép thân giày', nameEn: 'Upper bonding', description: '热压、胶合与贴合温度时间控制', sortOrder: 20 },
  { code: 'KP-2026-003', nameZh: '质量检验', nameVi: 'Kiểm tra chất lượng', nameEn: 'Quality inspection', description: '外观、尺寸与功能检验标准', sortOrder: 30 },
  { code: 'KP-2026-004', nameZh: '设备操作', nameVi: 'Vận hành thiết bị', nameEn: 'Machine operation', description: '飞织机与后段设备的安全操作与点检', sortOrder: 40 },
  { code: 'KP-2026-005', nameZh: '安全生产', nameVi: 'An toàn sản xuất', nameEn: 'Work safety', description: '车间安全规范、应急处置与劳保用品', sortOrder: 50 },
  { code: 'KP-2026-006', nameZh: '材料识别', nameVi: 'Nhận biết vật liệu', nameEn: 'Material identification', description: '纱线、胶水与辅料的牌号识别与存放', sortOrder: 60 },
];

/** 题号 → 难度 + 知识点编号 + 状态（状态分布：5 发布 / 2 待审 / 1 驳回 / 1 草稿） */
const QUESTION_PLAN: Array<{
  code: string;
  difficulty: ExamQuestionDifficulty;
  kpCodes: string[];
  status: ExamQuestionStatus;
  remark?: string;
}> = [
  { code: 'Q-2026-0001', difficulty: 'EASY', kpCodes: ['KP-2026-001'], status: 'PUBLISHED' },
  { code: 'Q-2026-0002', difficulty: 'MEDIUM', kpCodes: ['KP-2026-001', 'KP-2026-004'], status: 'PUBLISHED' },
  { code: 'Q-2026-0003', difficulty: 'HARD', kpCodes: ['KP-2026-003'], status: 'PUBLISHED', },
  { code: 'Q-2026-0004', difficulty: 'MEDIUM', kpCodes: ['KP-2026-002', 'KP-2026-006'], status: 'PUBLISHED' },
  { code: 'Q-2026-0005', difficulty: 'EASY', kpCodes: ['KP-2026-005'], status: 'PUBLISHED' },
  { code: 'Q-2026-0006', difficulty: 'MEDIUM', kpCodes: ['KP-2026-006'], status: 'PENDING' },
  { code: 'Q-2026-0007', difficulty: 'HARD', kpCodes: ['KP-2026-003', 'KP-2026-002'], status: 'PENDING' },
  { code: 'Q-2026-0008', difficulty: 'MEDIUM', kpCodes: ['KP-2026-003'], status: 'REJECTED', remark: '评分项描述缺少越南语版本，请补充后重新提交' },
  { code: 'Q-2026-0009', difficulty: 'HARD', kpCodes: ['KP-2026-004'], status: 'DRAFT' },
];

async function main(): Promise<void> {
  for (const kp of KNOWLEDGE_POINTS) {
    await prisma.examKnowledgePoint.upsert({
      where: { code: kp.code },
      update: {
        nameZh: kp.nameZh,
        nameVi: kp.nameVi,
        nameEn: kp.nameEn,
        description: kp.description,
        sortOrder: kp.sortOrder,
        enabled: true,
        deletedAt: null,
      },
      create: kp,
    });
  }
  console.log(`知识点：${KNOWLEDGE_POINTS.length} 个（upsert）`);

  const kpMap = new Map(
    (await prisma.examKnowledgePoint.findMany({ where: { code: { in: KNOWLEDGE_POINTS.map((k) => k.code) } } })).map(
      (row) => [row.code, row.id],
    ),
  );

  let updated = 0;
  for (const plan of QUESTION_PLAN) {
    const question = await prisma.examQuestion.findFirst({
      where: { code: plan.code, deletedAt: null },
      select: { id: true, version: true },
    });
    if (!question) {
      console.log(`跳过 ${plan.code}：题目不存在（先跑 seed-exam-question.ts）`);
      continue;
    }
    const now = new Date();
    await prisma.examQuestion.update({
      where: { id: question.id },
      data: {
        difficulty: plan.difficulty,
        status: plan.status,
        reviewedAt: plan.status === 'DRAFT' ? null : now,
        reviewRemark: plan.remark ?? null,
        publishedAt: plan.status === 'PUBLISHED' ? now : null,
        version: { increment: 1 },
      },
    });
    await prisma.examQuestionKnowledgePoint.deleteMany({ where: { questionId: question.id } });
    const ids = plan.kpCodes.map((code) => kpMap.get(code)).filter((id): id is string => Boolean(id));
    if (ids.length > 0) {
      await prisma.examQuestionKnowledgePoint.createMany({
        data: ids.map((knowledgePointId) => ({ questionId: question.id, knowledgePointId })),
      });
    }
    updated += 1;
  }
  console.log(`题目：${updated} 道已回填难度 / 知识点 / 审核状态`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });