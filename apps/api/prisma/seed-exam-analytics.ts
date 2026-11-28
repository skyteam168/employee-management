/**
 * 知识点掌握热力图演示数据（M4-02，幂等）：
 * 造 2 场已出成绩的考试任务（复用 M3-03 已发布试卷 P-2026-0001），
 * 6 名一线员工各一条「已交卷 + 已判分 + 已发布」成绩，逐题得分按固定表写入：
 * - 两场都故意让「安全生产」（KP-2026-005）与「材料识别」（KP-2026-006）得分率 < 60%，便于看薄弱榜；
 * - 得分表写死、不用随机数，冒烟与浏览器实测可断言；重复执行只补缺，不覆盖已有改动。
 * 幂等键：任务 code（T-DEMO-M4-02-A/B）、作答 (taskId, employeeId, attemptNo=1)、
 *        作答明细 (attemptId, paperQuestionId)。
 * 只用演示数据，生产环境不要执行。
 * 用法：cd apps/api && pnpm tsx prisma/seed-exam-analytics.ts
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-exam-analytics.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-exam-analytics.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

/** 复用 M3-03 的已发布试卷（5 题、总分 31、及格线 18.6，覆盖 6 个知识点） */
const PAPER_CODE = 'P-2026-0001';

/** 参与演示的 6 名一线员工（分布在裁剪A班 / 裁剪B班 / 缝制A班 / 包装A班，热力图部门维度有 4 列） */
const EMPLOYEE_NOS = ['NV0001', 'NV0002', 'NV0003', 'NV0004', 'NV0005', 'NV0008'];

interface TaskSeed {
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn: string;
  status: 'PUBLISHED' | 'CLOSED';
  /** 任务下发起（UTC，HCM 为 +7） */
  startAt: Date;
  endAt: Date;
  /** 交卷时间（按员工序号错开，同一天内） */
  submitBaseAt: Date;
  /** 判分 / 发布成绩时间（决定统计区间） */
  resultPublishedAt: Date;
  /**
   * 逐题得分，键为工号，数组按试卷题位顺序（paperQuestion.sortOrder）：
   * 题位 1 Q-0001 5 分 KP-2026-001；2 Q-0002 5 分 KP-2026-004/001；3 Q-0003 8 分 KP-2026-003；
   * 4 Q-0004 8 分 KP-2026-006/002；5 Q-0005 5 分 KP-2026-005
   */
  scores: Record<string, number[]>;
}

const TASK_SEEDS: TaskSeed[] = [
  {
    code: 'T-DEMO-M4-02-A',
    titleZh: '2026 年 11 月鞋面工艺月考 A 卷',
    titleVi: 'Bài kiểm tra tháng 11/2026 - Công nghệ thân giày, đề A',
    titleEn: 'Nov 2026 Upper Process Monthly Test (Form A)',
    status: 'CLOSED',
    startAt: new Date('2026-11-08T01:00:00.000Z'),
    endAt: new Date('2026-11-12T10:00:00.000Z'),
    submitBaseAt: new Date('2026-11-10T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-11-13T03:00:00.000Z'),
    scores: {
      NV0001: [5, 5, 4, 0, 0],
      NV0002: [5, 3, 8, 3, 2],
      NV0003: [5, 5, 8, 0, 0],
      NV0004: [5, 3, 4, 3, 0],
      NV0005: [5, 5, 8, 0, 2],
      NV0008: [5, 3, 8, 3, 0],
    },
  },
  {
    code: 'T-DEMO-M4-02-B',
    titleZh: '2026 年 11 月鞋面工艺月考 B 卷',
    titleVi: 'Bài kiểm tra tháng 11/2026 - Công nghệ thân giày, đề B',
    titleEn: 'Nov 2026 Upper Process Monthly Test (Form B)',
    status: 'PUBLISHED',
    startAt: new Date('2026-11-18T01:00:00.000Z'),
    endAt: new Date('2026-11-22T10:00:00.000Z'),
    submitBaseAt: new Date('2026-11-20T02:00:00.000Z'),
    resultPublishedAt: new Date('2026-11-23T03:00:00.000Z'),
    scores: {
      NV0001: [5, 5, 8, 3, 2],
      NV0002: [5, 5, 8, 8, 5],
      NV0003: [3, 5, 8, 0, 2],
      NV0004: [5, 3, 8, 3, 0],
      NV0005: [5, 5, 4, 3, 5],
      NV0008: [5, 3, 8, 3, 2],
    },
  },
];

const round2 = (n: number): number => Number(n.toFixed(2));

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
        select: { id: true, questionId: true, score: true, sortOrder: true, question: { select: { code: true } } },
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

  const employees = await prisma.employee.findMany({
    where: { employeeNo: { in: EMPLOYEE_NOS }, deletedAt: null },
    select: { id: true, employeeNo: true, displayName: true },
  });
  const employeeMap = new Map(employees.map((e) => [e.employeeNo, e]));
  const missing = EMPLOYEE_NOS.filter((no) => !employeeMap.has(no));
  if (missing.length > 0) {
    console.log(`跳过部分人员：库内未找到 ${missing.join(', ')}`);
  }
  if (employeeMap.size === 0) {
    console.log('跳过：没有可用的演示员工，请先执行 seed.ts');
    return;
  }

  const totalScore = Number(paper.totalScore);
  const passScore = Number(paper.passScore);

  for (const seed of TASK_SEEDS) {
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
        remark: 'M4-02 知识点掌握热力图演示数据（幂等脚本生成）',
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

    // 下发目标与参与人：按指定人（EMPLOYEE），一人一行，与 M3-04 圈人结果同构
    let attemptCreated = 0;
    let attemptSkipped = 0;
    for (const [index, no] of EMPLOYEE_NOS.entries()) {
      const employee = employeeMap.get(no);
      const scores = seed.scores[no];
      if (!employee || !scores || scores.length !== paper.questions.length) continue;

      const target = await prisma.examTaskTarget.findFirst({
        where: { taskId: task.id, targetType: 'EMPLOYEE', employeeId: employee.id },
        select: { id: true },
      });
      const targetId =
        target?.id ??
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

      const scoreTotal = round2(scores.reduce((sum, n) => sum + n, 0));
      const submittedAt = new Date(seed.submitBaseAt.getTime() + index * 45 * 60 * 1000);
      const startedAt = new Date(submittedAt.getTime() - 40 * 60 * 1000);
      const deadlineAt = new Date(
        Math.min(startedAt.getTime() + paper.durationMinutes * 60 * 1000, seed.endAt.getTime()),
      );
      const gradedAt = seed.resultPublishedAt;

      const existAttempt = await prisma.examAttempt.findUnique({
        where: { taskId_employeeId_attemptNo: { taskId: task.id, employeeId: employee.id, attemptNo: 1 } },
        select: { id: true },
      });
      if (existAttempt) {
        attemptSkipped += 1;
      } else {
        attemptCreated += 1;
      }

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
          score: scoreTotal,
          passed: scoreTotal >= passScore,
          gradingStatus: 'GRADED',
          objectiveScore: scoreTotal,
          gradedAt,
          publishedAt: seed.resultPublishedAt,
          deviceInfo: 'seed: demo',
        },
        select: { id: true },
      });

      for (const [qIndex, pq] of paper.questions.entries()) {
        const got = scores[qIndex] ?? 0;
        await prisma.examAttemptAnswer.upsert({
          where: { attemptId_paperQuestionId: { attemptId: attempt.id, paperQuestionId: pq.id } },
          update: {},
          create: {
            id: randomUUID(),
            attemptId: attempt.id,
            paperQuestionId: pq.id,
            questionId: pq.questionId,
            answerJson: JSON.stringify({ keys: ['A'] }),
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

    console.log(
      `${task.code} ${seed.titleZh} status=${task.status} 新建成绩 ${attemptCreated} 条 / 已存在跳过 ${attemptSkipped} 条`,
    );
  }

  console.log(`已完成：试卷 ${PAPER_CODE} 总分 ${totalScore} 及格线 ${passScore}，题目 ${paper.questions.length} 道`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });