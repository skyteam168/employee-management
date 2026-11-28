/**
 * M6-28 幂等补数：把「国籍 / 婚姻状况 / 班次」三组字典写入 sys_dict / sys_dict_item。
 *
 * - 只 upsert 字典类型与明细，不改员工数据、不删任何已有字典项、不动其它字典；
 * - 数据源与 prisma/seed.ts 同源（@em/shared 的 DICT_ENUM_SEEDS），避免两处各写一份；
 * - 可重复执行：已存在项按标签与排序更新，HR 后加的自定义项保持原样。
 * 用法（cwd=apps/api，需先构建 @em/shared）：npx tsx scripts/m6-28-dict-upsert.ts
 */
import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { DICT_ENUM_SEEDS } from '@em/shared';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  for (const d of DICT_ENUM_SEEDS) {
    const dict = await prisma.dict.upsert({
      where: { code: d.code },
      update: { nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn },
      create: { id: randomUUID(), code: d.code, nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn },
    });
    let created = 0;
    let updated = 0;
    for (let i = 0; i < d.items.length; i++) {
      const item = d.items[i];
      const existed = await prisma.dictItem.findUnique({
        where: { dictId_itemKey: { dictId: dict.id, itemKey: item.code } },
      });
      await prisma.dictItem.upsert({
        where: { dictId_itemKey: { dictId: dict.id, itemKey: item.code } },
        update: { labelZh: item.zh, labelVi: item.vi, labelEn: item.en, sortOrder: i, status: 1 },
        create: {
          id: randomUUID(),
          dictId: dict.id,
          itemKey: item.code,
          labelZh: item.zh,
          labelVi: item.vi,
          labelEn: item.en,
          sortOrder: i,
        },
      });
      if (existed) updated += 1;
      else created += 1;
    }
    console.log(`[dict] ${d.code}（${d.nameZh}）新增 ${created} 项 / 更新 ${updated} 项`);
  }
  const dicts = await prisma.dict.findMany({ where: { code: { in: DICT_ENUM_SEEDS.map((d) => d.code) } } });
  const counts = await prisma.dictItem.groupBy({
    by: ['dictId'],
    _count: { _all: true },
    where: { dictId: { in: dicts.map((d) => d.id) } },
  });
  console.log(`[done] 三类字典明细行数合计 ${counts.reduce((sum, c) => sum + c._count._all, 0)}`);
}

main()
  .catch((err) => {
    console.error('[fail]', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());