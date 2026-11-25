/**
 * M3-05 冒烟脚本的数据库准备动作（被 scripts/smoke-exam-attempt-m3-05.ps1 调用，需在 apps/api 下执行）。
 *
 *   npx tsx scripts/m3-05-smoke-helpers.ts reset                 重置 T-2026-0002 上 NV0002/NV0003/NV0008 的作答记录
 *   npx tsx scripts/m3-05-smoke-helpers.ts expire <attemptId>    把某次作答的 deadlineAt 改到过去，模拟超时
 *
 * 只动考试作答两张表，不碰其他业务数据；输出一行 JSON 供 PowerShell 解析。
 */
import { PrismaClient } from '@prisma/client';

const TASK_CODE = 'T-2026-0002';
const EMPLOYEE_NOS = ['NV0002', 'NV0003', 'NV0008'];

const prisma = new PrismaClient();

async function reset(): Promise<Record<string, unknown>> {
  const task = await prisma.examTask.findFirst({ where: { code: TASK_CODE }, select: { id: true } });
  if (!task) throw new Error(`找不到任务 ${TASK_CODE}`);
  const employees = await prisma.employee.findMany({
    where: { employeeNo: { in: EMPLOYEE_NOS } },
    select: { id: true, employeeNo: true },
  });
  const employeeIds = employees.map((item) => item.id);
  const attempts = await prisma.examAttempt.findMany({
    where: { taskId: task.id, employeeId: { in: employeeIds } },
    select: { id: true },
  });
  const attemptIds = attempts.map((item) => item.id);
  const removedAnswers = attemptIds.length
    ? (await prisma.examAttemptAnswer.deleteMany({ where: { attemptId: { in: attemptIds } } })).count
    : 0;
  const removedAttempts = attemptIds.length
    ? (await prisma.examAttempt.deleteMany({ where: { id: { in: attemptIds } } })).count
    : 0;
  // 参与人表上的 attemptCount 是缓存计数，删作答必须一起归零，否则再开考会被判「次数已用尽」
  const resetParticipants = await prisma.examTaskParticipant.updateMany({
    where: { taskId: task.id, employeeId: { in: employeeIds } },
    data: { attemptCount: 0 },
  });
  return { taskId: task.id, employees: employees.length, removedAttempts, removedAnswers, resetParticipants: resetParticipants.count };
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
    const result =
      mode === 'reset' ? await reset() : mode === 'expire' && arg ? await expire(arg) : null;
    if (!result) throw new Error(`参数不支持：${mode ?? '(空)'}`);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(JSON.stringify({ error: (error as Error).message }));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();