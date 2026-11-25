/**
 * 冒烟数据清理：删除编号前缀 T-SMK4 的考试任务（含下发目标、参与人，级联删除）。
 * 已发布/已关闭的任务在业务上不允许删除，冒烟脚本用它收尾，保证脚本可重复执行。
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const deleted = await prisma.examTask.deleteMany({ where: { code: { startsWith: 'T-SMK4' } } });
  console.log(`[clean] 已删除冒烟考试任务 ${deleted.count} 条`);
}

main()
  .catch((err) => {
    console.error('[clean] 失败', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());