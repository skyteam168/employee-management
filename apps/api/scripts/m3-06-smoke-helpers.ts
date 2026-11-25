/**
 * M3-06 阅卷与成绩发布冒烟脚本的数据准备动作（被 scripts/smoke-exam-grading-m3-06.ps1 调用，需在 apps/api 下执行）。
 *
 *   npx tsx scripts/m3-06-smoke-helpers.ts reset              准备/复用一张「含简答题」的冒烟试卷与任务，清空 NV0002 / NV0003 的作答，并输出标准答案
 *   npx tsx scripts/m3-06-smoke-helpers.ts expire <attemptId> 把某次作答的 deadlineAt 改到过去，模拟超时
 *
 * 冒烟数据用固定编号 T-2026-9006 / P-2026-9006 / Q-2026-9006 标记，可重复执行，与业务任务互不影响。
 * 只动考试域的表；标准答案属于教师侧数据，仅用于脚本构造「全对」答案，不进入任何学员接口。
 */
import { PrismaClient } from '@prisma/client';

const TASK_CODE = 'T-2026-9006';
const PAPER_CODE = 'P-2026-9006';
const QUESTION_CODE = 'Q-2026-9006';
const EMPLOYEE_NOS = ['NV0002', 'NV0003'];
/** 冒烟卷取一道现成的已发布单选题，组卷分值 */
const OBJECTIVE_SCORE = 10;
const SUBJECTIVE_SCORE = 10;

const OBJECTIVE_TYPES = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK'];

const prisma = new PrismaClient();

async function ensureSubjectiveQuestion(): Promise<string> {
  const question = await prisma.examQuestion.upsert({
    where: { code: QUESTION_CODE },
    update: { status: 'PUBLISHED', publishedAt: new Date(), deletedAt: null, score: SUBJECTIVE_SCORE },
    create: {
      code: QUESTION_CODE,
      type: 'SHORT_ANSWER',
      contentZh: 'M3-06 冒烟专用：简述换批号（换款）时的操作步骤与自查要点。',
      contentVi: 'Dành riêng cho smoke M3-06: trình bày các bước và điểm tự kiểm tra khi đổi lô (đổi mã hàng).',
      answerZh: '停机确认 → 清理上一个批号的物料与半成品 → 核对工艺单与物料清单 → 换线换针并试缝 → 首件确认合格后批量投产。',
      answerVi: 'Dừng máy → dọn vật tư lô cũ → đối chiếu phiếu công nghệ → thay chỉ/kim và may thử → xác nhận mẫu đầu tiên đạt mới sản xuất.',
      analysisZh: '评分要点：步骤完整、含首件确认与记录。',
      analysisVi: 'Tiêu chí: đủ bước, có xác nhận mẫu đầu và ghi chép.',
      score: SUBJECTIVE_SCORE,
      difficulty: 'MEDIUM',
      status: 'PUBLISHED',
      publishedAt: new Date(),
      remark: 'M3-06 冒烟自动创建，可删除',
    },
    select: { id: true },
  });
  return question.id;
}

async function ensurePaper(questionId: string): Promise<{ id: string; totalScore: number; passScore: number }> {
  const objective = await prisma.examQuestion.findFirst({
    where: { type: 'SINGLE_CHOICE', status: 'PUBLISHED', deletedAt: null },
    orderBy: { code: 'asc' },
    select: { id: true },
  });
  if (!objective) throw new Error('题库里没有已发布的单选题，无法组冒烟卷');

  const totalScore = OBJECTIVE_SCORE + SUBJECTIVE_SCORE;
  const passScore = Number((totalScore * 0.6).toFixed(2));
  const paper = await prisma.examPaper.upsert({
    where: { code: PAPER_CODE },
    update: { totalScore, passScore, status: 'PUBLISHED', deletedAt: null },
    create: {
      code: PAPER_CODE,
      titleZh: 'M3-06 冒烟卷（含简答题）',
      titleVi: 'Đề smoke M3-06 (có câu tự luận)',
      remark: 'M3-06 冒烟自动创建，可删除',
      mode: 'MANUAL',
      totalScore,
      passScore,
      durationMinutes: 30,
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
    select: { id: true },
  });

  await prisma.examPaperQuestion.upsert({
    where: { paperId_questionId: { paperId: paper.id, questionId: objective.id } },
    update: { score: OBJECTIVE_SCORE, sortOrder: 1 },
    create: { paperId: paper.id, questionId: objective.id, score: OBJECTIVE_SCORE, sortOrder: 1 },
  });
  await prisma.examPaperQuestion.upsert({
    where: { paperId_questionId: { paperId: paper.id, questionId } },
    update: { score: SUBJECTIVE_SCORE, sortOrder: 2 },
    create: { paperId: paper.id, questionId, score: SUBJECTIVE_SCORE, sortOrder: 2 },
  });

  return { id: paper.id, totalScore, passScore };
}

async function ensureTask(paperId: string): Promise<string> {
  const now = new Date();
  const startAt = new Date(now.getTime() - 60 * 60 * 1000);
  const endAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const task = await prisma.examTask.upsert({
    where: { code: TASK_CODE },
    update: { paperId, startAt, endAt, status: 'PUBLISHED', deletedAt: null },
    create: {
      code: TASK_CODE,
      paperId,
      titleZh: 'M3-06 冒烟任务（判分与发布）',
      titleVi: 'Kỳ thi smoke M3-06 (chấm và phát hành)',
      remark: 'M3-06 冒烟自动创建，可删除',
      startAt,
      endAt,
      maxAttempts: 3,
      status: 'PUBLISHED',
      publishedAt: now,
    },
    select: { id: true },
  });
  return task.id;
}

async function reset(): Promise<Record<string, unknown>> {
  const questionId = await ensureSubjectiveQuestion();
  const paper = await ensurePaper(questionId);
  const taskId = await ensureTask(paper.id);

  const employees = await prisma.employee.findMany({
    where: { employeeNo: { in: EMPLOYEE_NOS } },
    select: { id: true, employeeNo: true },
  });
  if (employees.length !== EMPLOYEE_NOS.length) {
    throw new Error(`缺少员工：需要 ${EMPLOYEE_NOS.join(' / ')}`);
  }
  for (const employee of employees) {
    await prisma.examTaskParticipant.upsert({
      where: { taskId_employeeId: { taskId, employeeId: employee.id } },
      update: { attemptCount: 0 },
      create: { taskId, employeeId: employee.id, sourceType: 'EMPLOYEE', attemptCount: 0 },
    });
  }

  const employeeIds = employees.map((item) => item.id);
  const attempts = await prisma.examAttempt.findMany({
    where: { taskId, employeeId: { in: employeeIds } },
    select: { id: true },
  });
  const attemptIds = attempts.map((item) => item.id);
  const removedAnswers = attemptIds.length
    ? (await prisma.examAttemptAnswer.deleteMany({ where: { attemptId: { in: attemptIds } } })).count
    : 0;
  const removedAttempts = attemptIds.length
    ? (await prisma.examAttempt.deleteMany({ where: { id: { in: attemptIds } } })).count
    : 0;

  const paperRows = await prisma.examPaperQuestion.findMany({
    where: { paperId: paper.id },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      score: true,
      question: {
        select: {
          type: true,
          fillAnswers: true,
          answerZh: true,
          options: { select: { optionKey: true, isCorrect: true }, orderBy: { optionKey: 'asc' } },
        },
      },
    },
  });

  const questions = paperRows.map((row) => ({
    paperQuestionId: row.id,
    type: row.question.type,
    score: Number(row.score),
    keys: row.question.options.filter((option) => option.isCorrect).map((option) => option.optionKey),
    allKeys: row.question.options.map((option) => option.optionKey),
    fills: (row.question.fillAnswers ?? '').split('|'),
    referenceAnswer: row.question.answerZh ?? '',
    objective: OBJECTIVE_TYPES.includes(row.question.type),
  }));

  return {
    taskId,
    taskCode: TASK_CODE,
    paperId: paper.id,
    totalScore: paper.totalScore,
    passScore: paper.passScore,
    objectiveTotal: questions.filter((q) => q.objective).reduce((sum, q) => sum + q.score, 0),
    subjectiveTotal: questions.filter((q) => !q.objective).reduce((sum, q) => sum + q.score, 0),
    subjectiveCount: questions.filter((q) => !q.objective).length,
    removedAttempts,
    removedAnswers,
    questions,
  };
}

async function expire(attemptId: string): Promise<Record<string, unknown>> {
  const past = new Date(Date.now() - 60_000);
  const updated = await prisma.examAttempt.update({
    where: { id: attemptId },
    data: { deadlineAt: past },
    select: { id: true, status: true, deadlineAt: true },
  });
  return { attemptId: updated.id, status: updated.status, deadlineAt: updated.deadlineAt };
}

(async () => {
  const [mode, arg] = process.argv.slice(2);
  try {
    const result = mode === 'reset' ? await reset() : mode === 'expire' && arg ? await expire(arg) : null;
    if (!result) throw new Error(`参数不支持：${mode ?? '(空)'}`);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(JSON.stringify({ error: (error as Error).message }));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
