/**
 * 评选资格门槛演示数据（M4-04，幂等）：
 * 建一个 2026 年度评选批次（EL-2026-0001，全厂范围、不限岗位、基准日 2026-11-30），
 * 并写入 4 条默认门槛规则：工龄 ≥ 12 个月 / 近 2 次考核均为 A·B / 近 365 天考试均值 ≥ 60% 且通过率 ≥ 80% / 岗位技能要求全部满足。
 *
 * 候选池不在这里造：筛查由接口 `POST /elections/:id/screen` 执行（口径在
 * `apps/api/src/modules/election/election-eligibility.util.ts`），演示时点一下即可复现，
 * 冒烟脚本 `scripts/smoke-election-eligibility-m4-04.ps1` 也走同一个接口。
 *
 * 幂等键：批次 code（EL-2026-0001）+ 规则 (electionId, type)。重复执行只补缺。
 * 演示数据未筛查时 `screenedAt` 为 null，前端会提示「尚未执行资格筛查」。
 * 只用演示数据，生产环境不要执行。
 * 用法：cd apps/api && pnpm tsx prisma/seed-election.ts
 * 重跑（先清掉该批次的候选快照）：$env:RESET=1; pnpm tsx prisma/seed-election.ts
 */
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-election.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-election.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

const CODE = 'EL-2026-0001';

interface RuleSeed {
  type: 'SENIORITY' | 'APPRAISAL' | 'EXAM' | 'SKILL';
  enabled: boolean;
  params: Prisma.InputJsonObject;
}

/** 与 shared `defaultRules()` 口径一致：工龄 12 月 / 近 2 次 A·B / 均值 60% 通过率 80% / 岗位技能 */
const RULES: RuleSeed[] = [
  { type: 'SENIORITY', enabled: true, params: { minMonths: 12 } },
  { type: 'APPRAISAL', enabled: true, params: { periodCount: 2, acceptedGrades: ['A', 'B'] } },
  {
    type: 'EXAM',
    enabled: true,
    params: { windowDays: 365, minSample: 2, minScoreRate: 60, minPassRate: 80 },
  },
  { type: 'SKILL', enabled: true, params: { mode: 'POSITION', skillId: null, minLevel: null } },
];

async function main(): Promise<void> {
  if (process.env.RESET === '1') {
    const old = await prisma.election.findUnique({ where: { code: CODE }, select: { id: true } });
    if (old) {
      await prisma.electionCandidate.deleteMany({ where: { electionId: old.id } });
      await prisma.electionRule.deleteMany({ where: { electionId: old.id } });
      await prisma.election.delete({ where: { id: old.id } });
      console.log(`  reset: removed ${CODE}`);
    }
  }

  const existing = await prisma.election.findUnique({ where: { code: CODE } });
  const election =
    existing ??
    (await prisma.election.create({
      data: {
        id: randomUUID(),
        code: CODE,
        nameZh: '2026 年度班组长评选',
        nameVi: 'Bầu chọn tổ trưởng năm 2026',
        nameEn: '2026 Team Leader Election',
        year: 2026,
        // 基准日：演示数据里的考核 / 考试成绩都在这之前发布，工资（工龄）按此日计算
        baseDate: new Date('2026-11-30T00:00:00.000Z'),
        status: 'DRAFT',
        remark: '演示批次：全厂范围、不限岗位；执行资格筛查后生成候选池快照',
      },
    }));
  console.log(`  election: ${election.code} (${election.id}) status=${election.status}`);

  for (const rule of RULES) {
    await prisma.electionRule.upsert({
      where: { electionId_type: { electionId: election.id, type: rule.type } },
      update: { enabled: rule.enabled, params: rule.params },
      create: {
        id: randomUUID(),
        electionId: election.id,
        type: rule.type,
        enabled: rule.enabled,
        params: rule.params,
      },
    });
  }
  const ruleCount = await prisma.electionRule.count({ where: { electionId: election.id } });
  console.log(`  rules: ${ruleCount} 条`);
  const candidateCount = await prisma.electionCandidate.count({ where: { electionId: election.id } });
  console.log(`  candidates: ${candidateCount} 行（筛查前为 0，筛查后整批覆盖）`);

  await ensureDemoEligibleData();
  await syncElectionStatus(election.id);
}

/**
 * 演示用「够门槛」数据（幂等，只补缺）：
 * 现有演示库里考核记录（APPROVED）和员工技能等级都很稀疏，直接筛查会 0 人通过、页面看不出效果。
 * 这里给 6 名一线员工补两条已生效考核（2026-07、2026-08，等级 A/B）+ 按岗位技能要求补齐技能等级，
 * 让他们能通过门槛；其余员工保持原样，用于演示 4 类淘汰原因。
 * 所有补充行的 remark 都带 `[M4-04 演示]` 前缀，便于区分/清理。
 */
const DEMO_ELIGIBLE = [
  { employeeNo: 'NV0001', scores: [92, 88] },
  { employeeNo: 'NV0003', scores: [86, 91] },
  { employeeNo: 'NV0008', scores: [80, 84] },
  { employeeNo: 'NV0009', scores: [90, 78] },
  { employeeNo: 'NV0010', scores: [83, 87] },
  { employeeNo: 'NV0011', scores: [81, 85] },
];
const DEMO_PERIODS = [
  { start: '2026-07-01', end: '2026-07-31' },
  { start: '2026-08-01', end: '2026-08-31' },
];
const DEMO_REMARK = '[M4-04 演示]';

async function ensureDemoEligibleData(): Promise<void> {
  const template = await prisma.appraisalTemplate.findFirst({
    where: { code: 'AP-2026-MONTHLY', deletedAt: null },
    include: { grades: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!template) {
    console.warn('  demo data: 缺 AP-2026-MONTHLY 模板，跳过补充（先跑 pnpm prisma:seed）');
    return;
  }
  const admin = await prisma.user.findFirst({ where: { username: 'admin' }, select: { id: true, displayName: true } });
  let appraisalAdded = 0;
  let skillAdded = 0;
  let skillUpdated = 0;

  for (const target of DEMO_ELIGIBLE) {
    const employee = await prisma.employee.findFirst({
      where: { employeeNo: target.employeeNo, deletedAt: null },
      select: { id: true, deptId: true, positionId: true },
    });
    if (!employee) {
      console.warn(`  demo data: 找不到员工 ${target.employeeNo}，跳过`);
      continue;
    }

    // 1) 两条已生效考核（同期间已存在则不动）
    for (const [index, period] of DEMO_PERIODS.entries()) {
      const periodEnd = new Date(`${period.end}T00:00:00.000Z`);
      const periodStart = new Date(`${period.start}T00:00:00.000Z`);
      const existed = await prisma.appraisalRecord.findFirst({
        where: { employeeId: employee.id, periodStart, periodEnd, deletedAt: null },
        select: { id: true },
      });
      if (existed) continue;
      const score = target.scores[index] ?? 85;
      const grade = template.grades.find((g) => Number(g.minScore) <= score && score <= Number(g.maxScore));
      await prisma.appraisalRecord.create({
        data: {
          id: randomUUID(),
          code: `AR-M404-${target.employeeNo}-${period.end.slice(5, 7)}`,
          employeeId: employee.id,
          deptId: employee.deptId,
          templateId: template.id,
          templateCode: template.code,
          templateNameZh: template.nameZh,
          templateNameVi: template.nameVi,
          templateNameEn: template.nameEn,
          periodStart,
          periodEnd,
          totalScore: score,
          maxScore: template.maxScore,
          gradeLevel: grade?.level ?? null,
          gradeNameZh: grade?.nameZh ?? null,
          gradeNameVi: grade?.nameVi ?? null,
          gradeNameEn: grade?.nameEn ?? null,
          status: 'APPROVED',
          appraiserId: admin?.id ?? null,
          appraiserName: admin?.displayName ?? null,
          submittedAt: periodEnd,
          reviewedAt: new Date(`${period.end}T02:00:00.000Z`),
          reviewerId: admin?.id ?? null,
          reviewerName: admin?.displayName ?? null,
          reviewComment: `${DEMO_REMARK}资格门槛演示考核`,
          remark: `${DEMO_REMARK}资格门槛演示考核（M4-04）`,
          createdBy: admin?.id ?? null,
          updatedBy: admin?.id ?? null,
        },
      });
      appraisalAdded += 1;
    }

    // 2) 按岗位技能要求补齐技能等级（只升不降，已达标不动）
    if (!employee.positionId) continue;
    const required = await prisma.positionSkill.findMany({
      where: { positionId: employee.positionId },
      select: { skillId: true, requiredLevel: true },
    });
    for (const req of required) {
      const owned = await prisma.employeeSkill.findUnique({
        where: { employeeId_skillId: { employeeId: employee.id, skillId: req.skillId } },
        select: { id: true, level: true },
      });
      if (!owned) {
        await prisma.employeeSkill.create({
          data: {
            id: randomUUID(),
            employeeId: employee.id,
            skillId: req.skillId,
            level: req.requiredLevel,
            assessedAt: new Date('2026-08-31T00:00:00.000Z'),
            remark: `${DEMO_REMARK}岗位技能演示`,
          },
        });
        skillAdded += 1;
      } else if (owned.level < req.requiredLevel) {
        await prisma.employeeSkill.update({
          where: { id: owned.id },
          data: { level: req.requiredLevel, assessedAt: new Date('2026-08-31T00:00:00.000Z') },
        });
        skillUpdated += 1;
      }
    }
  }
  console.log(`  demo data: 补考核 ${appraisalAdded} 条、补技能 ${skillAdded} 条、升技能 ${skillUpdated} 条`);
}

/** 批次建好后默认 DRAFT；已有候选快照则保持规则里的一致性（这里不动 status，只提示） */
async function syncElectionStatus(electionId: string): Promise<void> {
  const count = await prisma.electionCandidate.count({ where: { electionId } });
  console.log(`  candidates after demo data: ${count} 行（点「执行筛查」重建）`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
    console.log('seed-election done.');
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });