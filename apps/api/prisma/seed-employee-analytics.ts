/**
 * 车间/班组排名与个人成长曲线演示数据（M4-03，幂等）：
 * 1) 造 6 场已出成绩的考试任务（2026-09 / 10 / 11 三个月，复用已发布试卷 P-2026-0001，5 题 / 总分 31 / 及格线 18.6）；
 * 2) 4 个班组各 3 名一线员工，每人区间内 5–6 场已发布成绩（已交卷 + 已判分 + 已发布 + 逐题得分）；
 * 3) 班组间**综合得分率**刻意留 7 分差：裁剪A班 78 / 裁剪B班 71 / 缝制A班 64 / 包装A班 57，
 *    班内三人 ±5 分拉开个人榜，各人随任务序列小幅上扬（成长曲线用）。
 *
 * 口径说明（重要）：
 * - 统计口径是「该员工区间内**全部**已发布成绩」，M4-02 演示任务（T-DEMO-M4-02-A/B）已有 6 人的成绩，
 *   因此这 6 人只补 4 场（2 场既有 + 4 场 = 6 场），并按「目标综合得分率 × 总场次 − 既有得分」反解新增得分，
 *   保证班组均分落在设计值上；其余 6 人补满 6 场。得分表写死、不用随机数，冒烟与浏览器实测可断言。
 * - 幂等键：任务 code（T-DEMO-M4-03-*）、作答 (taskId, employeeId, attemptNo=1)、作答明细 (attemptId, paperQuestionId)。
 *   重复执行只补缺，不覆盖已有改动；先跑 `seed.ts`（补 NV0009–NV0014 与 601 授权）再跑本脚本。
 * - 演示数据要重算时：`$env:RESET=1; pnpm tsx prisma/seed-employee-analytics.ts`（仅删本脚本 6 场任务的作答，不碰其他数据）。
 * 只用演示数据，生产环境不要执行。
 * 用法：cd apps/api && pnpm tsx prisma/seed-employee-analytics.ts
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-employee-analytics.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-employee-analytics.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

/** 复用 M3-03 的已发布试卷（5 题、总分 31、及格线 18.6） */
const PAPER_CODE = 'P-2026-0001';

/** 每人区间内应有的已发布考试场次（5–6 场） */
const TARGET_ATTEMPTS = 6;

interface TaskSeed {
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn: string;
  status: 'PUBLISHED' | 'CLOSED';
  startAt: Date;
  endAt: Date;
  /** 交卷基准时间（同一天内按员工序号错开） */
  submitBaseAt: Date;
  /** 判分 / 发布成绩时间（决定统计区间与曲线 X 轴顺序） */
  resultPublishedAt: Date;
}

/** 9 月两场 / 10 月两场 / 11 月两场（跨三个月，默认近 90 天区间全覆盖） */
const TASK_SEEDS: TaskSeed[] = [
  {
    code: 'T-DEMO-M4-03-2609A',
    titleZh: '2026 年 9 月鞋面工艺月考（上旬）',
    titleVi: 'Kiểm tra tháng 9/2026 - Công nghệ thân giày (đầu tháng)',
    titleEn: 'Sep 2026 Upper Process Test (Early)',
    status: 'CLOSED',
    startAt: new Date('2026-09-07T01:00:00.000Z'),
    endAt: new Date('2026-09-11T10:00:00.000Z'),
    submitBaseAt: new Date('2026-09-09T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-09-12T03:00:00.000Z'),
  },
  {
    code: 'T-DEMO-M4-03-2609B',
    titleZh: '2026 年 9 月鞋面工艺月考（下旬）',
    titleVi: 'Kiểm tra tháng 9/2026 - Công nghệ thân giày (cuối tháng)',
    titleEn: 'Sep 2026 Upper Process Test (Late)',
    status: 'CLOSED',
    startAt: new Date('2026-09-21T01:00:00.000Z'),
    endAt: new Date('2026-09-25T10:00:00.000Z'),
    submitBaseAt: new Date('2026-09-23T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-09-26T03:00:00.000Z'),
  },
  {
    code: 'T-DEMO-M4-03-2610A',
    titleZh: '2026 年 10 月鞋面工艺月考（上旬）',
    titleVi: 'Kiểm tra tháng 10/2026 - Công nghệ thân giày (đầu tháng)',
    titleEn: 'Oct 2026 Upper Process Test (Early)',
    status: 'CLOSED',
    startAt: new Date('2026-10-05T01:00:00.000Z'),
    endAt: new Date('2026-10-09T10:00:00.000Z'),
    submitBaseAt: new Date('2026-10-07T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-10-10T03:00:00.000Z'),
  },
  {
    code: 'T-DEMO-M4-03-2610B',
    titleZh: '2026 年 10 月鞋面工艺月考（下旬）',
    titleVi: 'Kiểm tra tháng 10/2026 - Công nghệ thân giày (cuối tháng)',
    titleEn: 'Oct 2026 Upper Process Test (Late)',
    status: 'CLOSED',
    startAt: new Date('2026-10-19T01:00:00.000Z'),
    endAt: new Date('2026-10-23T10:00:00.000Z'),
    submitBaseAt: new Date('2026-10-21T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-10-24T03:00:00.000Z'),
  },
  {
    code: 'T-DEMO-M4-03-2611A',
    titleZh: '2026 年 11 月鞋面工艺月考（上旬）',
    titleVi: 'Kiểm tra tháng 11/2026 - Công nghệ thân giày (đầu tháng)',
    titleEn: 'Nov 2026 Upper Process Test (Early)',
    status: 'CLOSED',
    startAt: new Date('2026-11-02T01:00:00.000Z'),
    endAt: new Date('2026-11-06T10:00:00.000Z'),
    submitBaseAt: new Date('2026-11-04T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-11-07T03:00:00.000Z'),
  },
  {
    code: 'T-DEMO-M4-03-2611B',
    titleZh: '2026 年 11 月鞋面工艺月考（下旬）',
    titleVi: 'Kiểm tra tháng 11/2026 - Công nghệ thân giày (cuối tháng)',
    titleEn: 'Nov 2026 Upper Process Test (Late)',
    status: 'PUBLISHED',
    startAt: new Date('2026-11-16T01:00:00.000Z'),
    endAt: new Date('2026-11-20T10:00:00.000Z'),
    submitBaseAt: new Date('2026-11-18T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-11-21T03:00:00.000Z'),
  },
];

/** 已有 M4-02 成绩的 6 人跳过这两场（每场只补 4 场，全区间仍是 6 场） */
const SKIP_FOR_LEGACY = [1, 3];

interface MemberSeed {
  no: string;
  teamCode: string;
  /** 该员工区间内**综合**得分率（含既有 M4-02 成绩），班组内 +5 / 0 / -5 拉开个人榜 */
  targetRate: number;
}

const TEAM_TARGETS: Array<{ teamCode: string; teamRate: number; members: MemberSeed[] }> = [
  {
    teamCode: 'TM010101',
    teamRate: 78,
    members: [
      { no: 'NV0001', teamCode: 'TM010101', targetRate: 83 },
      { no: 'NV0002', teamCode: 'TM010101', targetRate: 78 },
      { no: 'NV0009', teamCode: 'TM010101', targetRate: 73 },
    ],
  },
  {
    teamCode: 'TM010102',
    teamRate: 71,
    members: [
      { no: 'NV0003', teamCode: 'TM010102', targetRate: 76 },
      { no: 'NV0010', teamCode: 'TM010102', targetRate: 71 },
      { no: 'NV0011', teamCode: 'TM010102', targetRate: 66 },
    ],
  },
  {
    teamCode: 'TM010201',
    teamRate: 64,
    members: [
      { no: 'NV0004', teamCode: 'TM010201', targetRate: 69 },
      { no: 'NV0008', teamCode: 'TM010201', targetRate: 64 },
      { no: 'NV0012', teamCode: 'TM010201', targetRate: 59 },
    ],
  },
  {
    teamCode: 'TM020101',
    teamRate: 57,
    members: [
      { no: 'NV0005', teamCode: 'TM020101', targetRate: 62 },
      { no: 'NV0013', teamCode: 'TM020101', targetRate: 57 },
      { no: 'NV0014', teamCode: 'TM020101', targetRate: 52 },
    ],
  },
];

const round2 = (n: number): number => Number(n.toFixed(2));

/**
 * 把整数总分按各题满分比例拆成逐题得分（最大余数法，单题不超满分，合计精确等于 total）。
 */
function splitScore(total: number, maxes: number[]): number[] {
  const maxSum = maxes.reduce((a, b) => a + b, 0);
  const raw = maxes.map((m) => (total * m) / maxSum);
  const base = raw.map((v) => Math.floor(v));
  let rest = total - base.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ frac: v - base[i]!, i })).sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (rest <= 0) break;
    if (base[i]! < maxes[i]!) {
      base[i] = base[i]! + 1;
      rest -= 1;
    }
  }
  while (rest > 0) {
    const i = maxes.findIndex((m, idx) => base[idx]! < m);
    if (i < 0) break;
    base[i] = base[i]! + 1;
    rest -= 1;
  }
  return base;
}

/**
 * 按「需要拿到的整数总分」生成 n 场的得分：先按均值铺开，再叠加上扬趋势（总和保持不变，单场夹在 0..满分）。
 */
function planScores(total: number, n: number, maxScore: number): number[] {
  const avg = total / n;
  const offsets =
    n === 6
      ? [-2.4, -1.4, -0.5, 0.5, 1.4, 2.4]
      : n === 4
        ? [-2, -0.7, 0.7, 2]
        : Array.from({ length: n }, (_, i) => i - (n - 1) / 2);
  const scores = offsets.map((o) => Math.min(maxScore, Math.max(0, Math.round(avg + o))));
  let diff = total - scores.reduce((a, b) => a + b, 0);
  let guard = 500;
  while (diff !== 0 && guard-- > 0) {
    const idx = scores.map((v, i) => ({ v, i }));
    if (diff > 0) {
      idx.sort((a, b) => a.v - b.v);
      const pick = idx.find((x) => x.v < maxScore);
      if (!pick) break;
      scores[pick.i] = scores[pick.i]! + 1;
      diff -= 1;
    } else {
      idx.sort((a, b) => b.v - a.v);
      const pick = idx.find((x) => x.v > 0);
      if (!pick) break;
      scores[pick.i] = scores[pick.i]! - 1;
      diff += 1;
    }
  }
  return scores;
}

async function main(): Promise<void> {
  const paper = await prisma.examPaper.findFirst({
    where: { code: PAPER_CODE, deletedAt: null },
    select: {
      id: true,
      totalScore: true,
      passScore: true,
      durationMinutes: true,
      questions: {
        orderBy: { sortOrder: 'asc' },
        select: { id: true, questionId: true, score: true, sortOrder: true },
      },
    },
  });
  if (!paper) {
    console.log(`跳过：未找到试卷 ${PAPER_CODE}，请先执行 seed-exam-paper.ts`);
    return;
  }
  if (paper.questions.length === 0) {
    console.log(`跳过：试卷 ${PAPER_CODE} 没有题目`);
    return;
  }

  const allNos = TEAM_TARGETS.flatMap((t) => t.members.map((m) => m.no));
  const employees = await prisma.employee.findMany({
    where: { employeeNo: { in: allNos }, deletedAt: null },
    select: { id: true, employeeNo: true, displayName: true },
  });
  const employeeMap = new Map(employees.map((e) => [e.employeeNo, e]));
  const missing = allNos.filter((no) => !employeeMap.has(no));
  if (missing.length > 0) {
    console.log(`跳过部分人员：库内未找到 ${missing.join(', ')}（请先执行 pnpm prisma:seed 补 NV0009–NV0014）`);
  }
  if (employeeMap.size === 0) {
    console.log('跳过：没有可用的演示员工，请先执行 seed.ts');
    return;
  }

  const totalScore = Number(paper.totalScore);
  const passScore = Number(paper.passScore);
  const questionMaxes = paper.questions.map((q) => Number(q.score));
  const demoCodes = TASK_SEEDS.map((t) => t.code);

  // 演示数据重算（仅删本脚本演示任务的作答，不碰其他数据）：RESET=1 时先清后建
  if (process.env.RESET === '1') {
    const demoTaskIds = (
      await prisma.examTask.findMany({ where: { code: { in: demoCodes } }, select: { id: true } })
    ).map((t) => t.id);
    if (demoTaskIds.length > 0) {
      const demoAttempts = (
        await prisma.examAttempt.findMany({ where: { taskId: { in: demoTaskIds } }, select: { id: true } })
      ).map((a) => a.id);
      if (demoAttempts.length > 0) {
        await prisma.examAttemptAnswer.deleteMany({ where: { attemptId: { in: demoAttempts } } });
        await prisma.examAttemptQuestion.deleteMany({ where: { attemptId: { in: demoAttempts } } });
        await prisma.examAttempt.deleteMany({ where: { id: { in: demoAttempts } } });
      }
      console.log(`RESET：已清除演示作答 ${demoAttempts.length} 条，准备重算`);
    }
  }

  // 既有已发布成绩（M4-02 等非本脚本任务）：作为固定输入参与反解
  // 注意口径：排名接口的得分率分母是「各场试卷总分之和」（不同试卷总分不同），所以这里按试卷总分累加分母
  const legacyRows = await prisma.examAttempt.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      publishedAt: { not: null },
      gradingStatus: 'GRADED',
      task: { code: { notIn: demoCodes } },
    },
    select: { employeeId: true, score: true, paper: { select: { totalScore: true } } },
  });
  const legacy = new Map<string, { count: number; sum: number; denom: number }>();
  for (const row of legacyRows) {
    const item = legacy.get(row.employeeId) ?? { count: 0, sum: 0, denom: 0 };
    item.count += 1;
    item.sum += Number(row.score ?? 0);
    item.denom += Number(row.paper?.totalScore ?? totalScore);
    legacy.set(row.employeeId, item);
  }

  /** 每个员工本次要写的 4 / 6 场得分（按 TASK_SEEDS 顺序，跳过的场次为 null） */
  const plans = new Map<string, { scores: number[]; taskIndexes: number[]; targetSum: number; legacyDenom: number }>();
  for (const team of TEAM_TARGETS) {
    for (const member of team.members) {
      const employee = employeeMap.get(member.no);
      if (!employee) continue;
      const legacyItem = legacy.get(employee.id) ?? { count: 0, sum: 0, denom: 0 };
      const slots = TASK_SEEDS.map((_, i) => i).filter((i) =>
        legacyItem.count > 0 ? !SKIP_FOR_LEGACY.includes(i) : true,
      );
      const n = Math.min(slots.length, Math.max(1, TARGET_ATTEMPTS - legacyItem.count));
      const taskIndexes = slots.slice(0, n);
      // 目标得分率 × 总分母（既有 + 本次）− 既有得分 = 本次需要拿到的总分
      const denom = legacyItem.denom + n * totalScore;
      const targetTotal = (member.targetRate / 100) * denom - legacyItem.sum;
      const scores = planScores(Math.max(0, Math.round(targetTotal)), n, totalScore);
      plans.set(member.no, {
        scores,
        taskIndexes,
        targetSum: scores.reduce((a, b) => a + b, 0),
        legacyDenom: legacyItem.denom,
      });
    }
  }

  let createdTotal = 0;
  let skippedTotal = 0;

  for (const [taskIndex, seed] of TASK_SEEDS.entries()) {
    const task = await prisma.examTask.upsert({
      where: { code: seed.code },
      update: {},
      create: {
        id: randomUUID(),
        code: seed.code,
        paperId: paper.id,
        titleZh: seed.titleZh,
        titleVi: seed.titleVi,
        titleEn: seed.titleEn,
        remark: 'M4-03 车间班组排名与个人成长曲线演示数据（幂等脚本生成）',
        startAt: seed.startAt,
        endAt: seed.endAt,
        maxAttempts: 1,
        shuffleQuestions: false,
        shuffleOptions: false,
        status: seed.status,
        publishedAt: seed.startAt,
        closedAt: seed.status === 'CLOSED' ? seed.endAt : null,
      },
      select: { id: true, code: true, status: true },
    });

    // 参与人：12 人全部纳入（既有成绩的人缺席 2 场，参与率有区分度）
    for (const employee of employees) {
      const existTarget = await prisma.examTaskTarget.findFirst({
        where: { taskId: task.id, targetType: 'EMPLOYEE', employeeId: employee.id },
        select: { id: true },
      });
      const targetId =
        existTarget?.id ??
        (
          await prisma.examTaskTarget.create({
            data: { id: randomUUID(), taskId: task.id, targetType: 'EMPLOYEE', employeeId: employee.id },
            select: { id: true },
          })
        ).id;
      await prisma.examTaskParticipant.upsert({
        where: { taskId_employeeId: { taskId: task.id, employeeId: employee.id } },
        update: {},
        create: {
          id: randomUUID(),
          taskId: task.id,
          employeeId: employee.id,
          sourceType: 'EMPLOYEE',
          sourceTargetId: targetId,
          attemptCount: 1,
        },
      });
    }

    let created = 0;
    let skipped = 0;
    for (const [order, employeeNo] of allNos.entries()) {
      const employee = employeeMap.get(employeeNo);
      const plan = plans.get(employeeNo);
      if (!employee || !plan) continue;
      const slot = plan.taskIndexes.indexOf(taskIndex);
      if (slot < 0) continue; // 该员工这场所未参加 / 已由 M4-02 覆盖
      const target = plan.scores[slot]!;
      const perQuestion = splitScore(target, questionMaxes);

      const submittedAt = new Date(seed.submitBaseAt.getTime() + order * 45 * 60 * 1000);
      const startedAt = new Date(submittedAt.getTime() - 40 * 60 * 1000);
      const deadlineAt = new Date(
        Math.min(startedAt.getTime() + paper.durationMinutes * 60 * 1000, seed.endAt.getTime()),
      );
      const gradedAt = seed.resultPublishedAt;
      const existAttempt = await prisma.examAttempt.findUnique({
        where: { taskId_employeeId_attemptNo: { taskId: task.id, employeeId: employee.id, attemptNo: 1 } },
        select: { id: true },
      });
      if (existAttempt) skipped += 1;
      else created += 1;

      const attempt = await prisma.examAttempt.upsert({
        where: { taskId_employeeId_attemptNo: { taskId: task.id, employeeId: employee.id, attemptNo: 1 } },
        update: {},
        create: {
          id: randomUUID(),
          taskId: task.id,
          paperId: paper.id,
          employeeId: employee.id,
          attemptNo: 1,
          status: 'SUBMITTED',
          startedAt,
          deadlineAt,
          submittedAt,
          lastSavedAt: submittedAt,
          answeredCount: paper.questions.length,
          score: round2(target),
          passed: round2(target) >= passScore,
          gradingStatus: 'GRADED',
          objectiveScore: round2(target),
          gradedAt,
          publishedAt: seed.resultPublishedAt,
          deviceInfo: 'seed: demo',
        },
        select: { id: true },
      });

      for (const [qIndex, pq] of paper.questions.entries()) {
        const got = perQuestion[qIndex] ?? 0;
        await prisma.examAttemptAnswer.upsert({
          where: { attemptId_paperQuestionId: { attemptId: attempt.id, paperQuestionId: pq.id } },
          update: {},
          create: {
            id: randomUUID(),
            attemptId: attempt.id,
            paperQuestionId: pq.id,
            questionId: pq.questionId,
            answerJson: JSON.stringify({ keys: [got >= Number(pq.score) ? 'A' : 'B'] }),
            answeredAt: new Date(submittedAt.getTime() - 5 * 60 * 1000),
            score: round2(got),
            autoGraded: true,
            gradedAt,
          },
        });
        await prisma.examAttemptQuestion.upsert({
          where: { attemptId_paperQuestionId: { attemptId: attempt.id, paperQuestionId: pq.id } },
          update: {},
          create: {
            id: randomUUID(),
            attemptId: attempt.id,
            paperQuestionId: pq.id,
            sortOrder: pq.sortOrder,
            optionOrderJson: null,
          },
        });
      }
    }

    createdTotal += created;
    skippedTotal += skipped;
    console.log(
      `${task.code} ${seed.titleZh} status=${task.status} 参与人 ${employees.length} 新建成绩 ${created} 条 / 已存在跳过 ${skipped} 条`,
    );
  }

  console.log(`--- 设计口径（综合得分率，含既有 M4-02 成绩）---`);
  for (const team of TEAM_TARGETS) {
    const detail = team.members
      .map((m) => {
        const employee = employeeMap.get(m.no);
        const plan = plans.get(m.no);
        if (!employee || !plan) return `${m.no} 缺`;
        const legacyItem = legacy.get(employee.id) ?? { count: 0, sum: 0, denom: 0 };
        const total = legacyItem.sum + plan.targetSum;
        const rate = round2((total / (plan.legacyDenom + plan.scores.length * totalScore)) * 100);
        return `${m.no} ${rate}%`;
      })
      .join(' / ');
    console.log(`${team.teamCode} 目标 ${team.teamRate}%：${detail}`);
  }
  console.log(
    `已完成：试卷 ${PAPER_CODE} 总分 ${totalScore} 及格线 ${passScore}，题 ${paper.questions.length} 道；本次新建 ${createdTotal} 条 / 跳过 ${skippedTotal} 条`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());