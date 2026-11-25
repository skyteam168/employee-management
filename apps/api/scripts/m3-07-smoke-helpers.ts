/**
 * M3-07 防作弊冒烟辅助脚本（开发库直读 / 直改，不经过 API）。
 *
 * 用法（在 apps/api 目录下）：
 *   npx tsx scripts/m3-07-smoke-helpers.ts snapshot <attemptId>
 *   npx tsx scripts/m3-07-smoke-helpers.ts task <taskId>
 *   npx tsx scripts/m3-07-smoke-helpers.ts toggle <taskId> <true|false> <true|false>
 *   npx tsx scripts/m3-07-smoke-helpers.ts clear-events <attemptId>
 *
 * 输出：一行 JSON（失败为 {"error":"..."}），由 scripts/smoke-exam-anti-cheat-m3-07.ps1 解析。
 * 说明：只动冒烟用的 T-2026-9006 / NV0002 / NV0003 环境，不碰业务数据。
 */
import { PrismaClient } from '@prisma/client';
import { buildAttemptOrders } from '../src/modules/exam/exam-shuffle';

const prisma = new PrismaClient();

/** 本次作答的题序 / 选项序快照 */
async function snapshot(attemptId: string): Promise<Record<string, unknown>> {
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    select: { id: true, taskId: true, attemptNo: true, switchCount: true, status: true },
  });
  if (!attempt) throw new Error(`作答不存在：${attemptId}`);
  const orders = await prisma.examAttemptQuestion.findMany({
    where: { attemptId },
    orderBy: { sortOrder: 'asc' },
    select: { paperQuestionId: true, sortOrder: true, optionOrderJson: true },
  });
  const events = await prisma.examAttemptEvent.findMany({
    where: { attemptId },
    orderBy: { occurredAt: 'asc' },
    select: { kind: true, durationSeconds: true },
  });
  return {
    attempt,
    orders: orders.map((order) => ({
      paperQuestionId: order.paperQuestionId,
      sortOrder: order.sortOrder,
      optionKeys: order.optionOrderJson ? (JSON.parse(order.optionOrderJson) as string[]) : null,
    })),
    eventCount: events.length,
    events,
  };
}

/** 任务开关 + 本卷题位原序（题序与选项原序） */
async function task(taskId: string): Promise<Record<string, unknown>> {
  const row = await prisma.examTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      code: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      paperId: true,
      maxAttempts: true,
      startAt: true,
      endAt: true,
    },
  });
  if (!row) throw new Error(`任务不存在：${taskId}`);
  const paperRows = await prisma.examPaperQuestion.findMany({
    where: { paperId: row.paperId },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      sortOrder: true,
      question: {
        select: {
          type: true,
          options: { select: { optionKey: true }, orderBy: { optionKey: 'asc' } },
        },
      },
    },
  });
  return {
    task: {
      id: row.id,
      code: row.code,
      shuffleQuestions: row.shuffleQuestions,
      shuffleOptions: row.shuffleOptions,
      paperId: row.paperId,
      maxAttempts: row.maxAttempts,
      startAt: row.startAt,
      endAt: row.endAt,
    },
    paperQuestions: paperRows.map((item) => ({
      paperQuestionId: item.id,
      sortOrder: item.sortOrder,
      type: item.question.type,
      allKeys: item.question.options.map((option) => option.optionKey),
    })),
  };
}

/** 用开考种子重算一遍顺序，比对快照（验证洗牌算法与开关） */
async function expectOrders(attemptId: string): Promise<Record<string, unknown>> {
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    select: { taskId: true, employeeId: true, attemptNo: true },
  });
  if (!attempt) throw new Error(`作答不存在：${attemptId}`);
  const taskRow = await prisma.examTask.findUnique({
    where: { id: attempt.taskId },
    select: { paperId: true, shuffleQuestions: true, shuffleOptions: true },
  });
  if (!taskRow) throw new Error(`任务不存在：${attempt.taskId}`);

  const rows = await prisma.examPaperQuestion.findMany({
    where: { paperId: taskRow.paperId },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      question: {
        select: {
          type: true,
          options: { select: { optionKey: true }, orderBy: { optionKey: 'asc' } },
        },
      },
    },
  });
  const seed = `${attempt.taskId}|${attempt.employeeId}|${attempt.attemptNo}`;
  const expected = buildAttemptOrders(
    rows,
    seed,
    taskRow.shuffleQuestions,
    taskRow.shuffleOptions,
  ).map((order) => ({
    paperQuestionId: order.paperQuestionId,
    sortOrder: order.sortOrder,
    optionKeys: order.optionOrderJson ? (JSON.parse(order.optionOrderJson) as string[]) : null,
  }));

  const actual = await prisma.examAttemptQuestion.findMany({
    where: { attemptId },
    orderBy: { sortOrder: 'asc' },
    select: { paperQuestionId: true, sortOrder: true, optionOrderJson: true },
  });
  const actualNorm = actual.map((order) => ({
    paperQuestionId: order.paperQuestionId,
    sortOrder: order.sortOrder,
    optionKeys: order.optionOrderJson ? (JSON.parse(order.optionOrderJson) as string[]) : null,
  }));

  return {
    matches: JSON.stringify(expected) === JSON.stringify(actualNorm),
    seed,
    shuffleQuestions: taskRow.shuffleQuestions,
    shuffleOptions: taskRow.shuffleOptions,
    originalOrder: rows.map((row) => row.id),
    expected,
    actual: actualNorm,
  };
}

/** 直接改任务乱序开关（任务已发布时 REST 会冻结目标与时间窗，这里只用于冒烟验证） */
async function toggle(taskId: string, questions: boolean, options: boolean): Promise<Record<string, unknown>> {
  const updated = await prisma.examTask.update({
    where: { id: taskId },
    data: { shuffleQuestions: questions, shuffleOptions: options },
    select: { id: true, shuffleQuestions: true, shuffleOptions: true },
  });
  return { task: updated };
}

/** 清掉某份作答的切屏事件（重复跑冒烟用） */
async function clearEvents(attemptId: string): Promise<Record<string, unknown>> {
  const removed = await prisma.examAttemptEvent.deleteMany({ where: { attemptId } });
  await prisma.examAttempt.update({
    where: { id: attemptId },
    data: { switchCount: 0, lastSwitchAt: null },
  });
  return { removedEvents: removed.count };
}

function parseBool(raw: string | undefined): boolean {
  return raw === 'true' || raw === '1';
}

(async () => {
  const [mode, arg1, arg2, arg3] = process.argv.slice(2);
  try {
    let result: Record<string, unknown> | null = null;
    if (mode === 'snapshot' && arg1) result = await snapshot(arg1);
    else if (mode === 'task' && arg1) result = await task(arg1);
    else if (mode === 'toggle' && arg1) result = await toggle(arg1, parseBool(arg2), parseBool(arg3));
    else if (mode === 'expect-orders' && arg1) result = await expectOrders(arg1);
    else if (mode === 'clear-events' && arg1) result = await clearEvents(arg1);
    if (!result) throw new Error(`参数不支持：${process.argv.slice(2).join(' ') || '(空)'}`);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();