/**
 * M6-28 班次旧值迁移（幂等）：把历史自由文本班次收敛到 A~E 五个班
 *   白班 / Ca sáng  → A
 *   Ca chiều        → B
 * 说明：
 * - 只动 currentShift，不碰其他字段；已迁移过的值不会重复命中（updateMany 按原值精确匹配）；
 * - 其余取值（A~E、null）原样保留；
 * 用法：cd apps/api && node --env-file=.env scripts/m6-28-shift-migrate.mjs
 */
import { PrismaClient } from '@prisma/client';

/** 旧值 → 新值（按用户确认的口径） */
const SHIFT_MAP = [
  ['白班', 'A'],
  ['Ca sáng', 'A'],
  ['Ca chiều', 'B'],
];

const prisma = new PrismaClient();

let total = 0;
for (const [from, to] of SHIFT_MAP) {
  const { count } = await prisma.employee.updateMany({
    where: { currentShift: from },
    data: { currentShift: to },
  });
  total += count;
  console.log(`${from} → ${to} 班：${count} 行`);
}

const rest = await prisma.employee.groupBy({ by: ['currentShift'], _count: { _all: true } });
console.log('迁移后取值分布：');
for (const r of rest) console.log(`  ${JSON.stringify(r.currentShift)} → ${r._count._all}`);
console.log(`合计迁移 ${total} 行`);

await prisma.$disconnect();