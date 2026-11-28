/**
 * 考核记录演示数据（M2-04），幂等：按固定编号 AR-2026-0001～0005 判断是否已存在。
 * 用法：cd apps/api && npx tsx prisma/seed-appraisal-record.ts
 * 依赖：seed.ts 已建好模板 AP-2026-MONTHLY 与员工 NV0001～NV0008。
 * 只用演示账号数据，不重置任何口令；生产环境不要执行。
 */
import { PrismaClient } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-appraisal-record.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-appraisal-record.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

const TEMPLATE_CODE = 'AP-2026-MONTHLY';
const PERIOD_START = new Date('2026-10-01T00:00:00.000Z');
const PERIOD_END = new Date('2026-10-31T00:00:00.000Z');

type ScorePair = { score: number; remark?: string };

type RecordSeed = {
  code: string;
  employeeNo: string;
  scores: ScorePair[];
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'APPEALING';
  remark?: string;
  reviewComment?: string;
  appealReason?: string;
};

/** 分数按模板指标 sortOrder 对齐：工作质量 40 / 工作效率 30 / 安全与纪律 20 / 团队协作 10 */
const RECORD_SEEDS: RecordSeed[] = [
  {
    code: 'AR-2026-0001',
    employeeNo: 'NV0001',
    scores: [
      { score: 37, remark: '裁片一次合格率 96%' },
      { score: 28, remark: '日均产出 420 片' },
      { score: 18 },
      { score: 9, remark: '配合新员工带教' },
    ],
    status: 'APPEALING',
    appealReason: '9 月产量数据未计入效率项，申请复核效率得分。',
  },
  {
    code: 'AR-2026-0002',
    employeeNo: 'NV0002',
    scores: [{ score: 32 }, { score: 24 }, { score: 16 }, { score: 8 }],
    status: 'APPROVED',
    reviewComment: '数据与产量报表一致，通过。',
  },
  {
    code: 'AR-2026-0003',
    employeeNo: 'NV0003',
    scores: [
      { score: 28, remark: '自动裁床换款损耗偏高' },
      { score: 20 },
      { score: 13 },
      { score: 7 },
    ],
    status: 'SUBMITTED',
    remark: '换款期效率偏低，待复核确认。',
  },
  {
    code: 'AR-2026-0004',
    employeeNo: 'NV0004',
    scores: [{ score: 34 }, { score: 26 }, { score: 17 }, { score: 8 }],
    status: 'REJECTED',
    reviewComment: '效率项缺少产量记录，补齐后重新提交。',
  },
  {
    code: 'AR-2026-0005',
    employeeNo: 'NV0005',
    scores: [{ score: 31 }, { score: 23 }, { score: 15 }, { score: 7 }],
    status: 'DRAFT',
    remark: '包装工位，待班组长补充协作项评分。',
  },
];

const round2 = (value: number): number => Number(Number(value).toFixed(2));

async function main() {
  const template = await prisma.appraisalTemplate.findFirst({
    where: { code: TEMPLATE_CODE, deletedAt: null },
    include: { indicators: { orderBy: { sortOrder: 'asc' } }, grades: true },
  });
  if (!template) throw new Error(`模板 ${TEMPLATE_CODE} 不存在，请先执行 prisma/seed.ts`);
  if (template.status !== 'ACTIVE') throw new Error(`模板 ${TEMPLATE_CODE} 不是启用状态`);

  const [leader, hr, worker] = await Promise.all([
    prisma.user.findUnique({ where: { username: 'leader01' } }),
    prisma.user.findUnique({ where: { username: 'hr01' } }),
    prisma.user.findUnique({ where: { username: 'worker01' } }),
  ]);
  if (!leader || !hr || !worker) throw new Error('演示账号缺失，请先执行 prisma/seed.ts');

  let created = 0;
  let skipped = 0;

  for (const seed of RECORD_SEEDS) {
    const exists = await prisma.appraisalRecord.findFirst({ where: { code: seed.code } });
    if (exists) {
      skipped += 1;
      continue;
    }

    const employee = await prisma.employee.findFirst({
      where: { employeeNo: seed.employeeNo, deletedAt: null },
      select: { id: true, deptId: true, displayName: true },
    });
    if (!employee) {
      console.warn(`  跳过 ${seed.code}：员工 ${seed.employeeNo} 不存在`);
      skipped += 1;
      continue;
    }
    if (seed.scores.length !== template.indicators.length) {
      throw new Error(`${seed.code} 分数条数与模板指标数不一致`);
    }

    const rows = template.indicators.map((indicator, index) => ({
      indicatorId: indicator.id,
      nameZh: indicator.nameZh,
      nameVi: indicator.nameVi,
      nameEn: indicator.nameEn,
      weight: Number(indicator.weight),
      maxScore: Number(indicator.maxScore),
      score: seed.scores[index].score,
      sortOrder: indicator.sortOrder ?? index,
      remark: seed.scores[index].remark ?? null,
    }));
    const weighted = rows.reduce((sum, item) => sum + (item.score / item.maxScore) * item.weight, 0);
    const totalScore = round2((weighted * Number(template.maxScore)) / 100);
    const grade = template.grades.find(
      (item) => totalScore >= Number(item.minScore) && totalScore <= Number(item.maxScore),
    );
    if (!grade) throw new Error(`${seed.code} 总分 ${totalScore} 未匹配评分区间`);

    const now = new Date();
    const submitted = seed.status !== 'DRAFT';
    const reviewed = seed.status === 'APPROVED' || seed.status === 'REJECTED';
    const appealing = seed.status === 'APPEALING';

    const events: Array<{
      type: 'CREATE' | 'SUBMIT' | 'APPROVE' | 'REJECT' | 'APPEAL';
      fromStatus?: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'APPEALING' | null;
      toStatus: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'APPEALING' | null;
      actorId: string;
      actorName: string;
      comment: string;
      createdAt: Date;
    }> = [
      {
        type: 'CREATE',
        toStatus: 'DRAFT',
        actorId: leader.id,
        actorName: leader.displayName,
        comment: '新建考核记录',
        createdAt: now,
      },
    ];
    if (submitted) {
      events.push({
        type: 'SUBMIT',
        fromStatus: 'DRAFT',
        toStatus: 'SUBMITTED',
        actorId: leader.id,
        actorName: leader.displayName,
        comment: '提交复核',
        createdAt: now,
      });
    }
    if (reviewed) {
      events.push({
        type: seed.status === 'APPROVED' ? 'APPROVE' : 'REJECT',
        fromStatus: 'SUBMITTED',
        toStatus: seed.status === 'APPROVED' ? 'APPROVED' : 'REJECTED',
        actorId: hr.id,
        actorName: hr.displayName,
        comment: seed.reviewComment ?? '',
        createdAt: now,
      });
    }
    if (appealing) {
      events.push({
        type: 'APPEAL',
        fromStatus: 'APPROVED',
        toStatus: 'APPEALING',
        actorId: worker.id,
        actorName: worker.displayName,
        comment: seed.appealReason ?? '',
        createdAt: now,
      });
    }

    await prisma.appraisalRecord.create({
      data: {
        code: seed.code,
        employeeId: employee.id,
        deptId: employee.deptId,
        templateId: template.id,
        templateCode: template.code,
        templateNameZh: template.nameZh,
        templateNameVi: template.nameVi,
        templateNameEn: template.nameEn,
        periodStart: PERIOD_START,
        periodEnd: PERIOD_END,
        totalScore,
        maxScore: template.maxScore,
        gradeLevel: grade.level,
        gradeNameZh: grade.nameZh,
        gradeNameVi: grade.nameVi,
        gradeNameEn: grade.nameEn,
        status: seed.status,
        appraiserId: leader.id,
        appraiserName: leader.displayName,
        submittedAt: submitted ? now : null,
        submittedById: submitted ? leader.id : null,
        submittedBy: submitted ? leader.displayName : null,
        reviewedAt: reviewed ? now : null,
        reviewerId: reviewed ? hr.id : null,
        reviewerName: reviewed ? hr.displayName : null,
        reviewComment: reviewed ? (seed.reviewComment ?? null) : null,
        appealReason: appealing ? (seed.appealReason ?? null) : null,
        appealedAt: appealing ? now : null,
        appealedById: appealing ? worker.id : null,
        appealedBy: appealing ? worker.displayName : null,
        remark: seed.remark ?? null,
        createdBy: leader.id,
        updatedBy: appealing ? worker.id : reviewed ? hr.id : submitted ? leader.id : leader.id,
        scores: { create: rows },
        events: {
          create: events.map((item, index) => ({
            ...item,
            createdAt: new Date(now.getTime() + index * 1000),
          })),
        },
      },
    });
    created += 1;
  }

  console.log(`考核记录演示数据：新建 ${created} 条，已存在跳过 ${skipped} 条`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });