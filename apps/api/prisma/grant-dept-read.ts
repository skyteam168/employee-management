/**
 * 补授权：给车间经理 / 部门主管追加「组织只读」权限（幂等，可重复执行）。
 * 背景：员工表单的组织下拉、组织架构页都依赖 system:dept:read；
 *       这两个角色需要看本范围内的组织树，但不需要维护组织。
 * seed.ts 已同步该授权，新环境直接跑 seed 即可，无需本脚本。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';

// PrismaClient 运行时不自动读 .env，这里手动加载（仅当前进程）
for (const line of readFileSync(resolve(process.cwd(), '.env'), 'utf8').split(/\r?\n/)) {
  const matched = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (matched && !process.env[matched[1]]) {
    process.env[matched[1]] = matched[2].replace(/^"|"$/g, '');
  }
}

const prisma = new PrismaClient();
const PERMISSION = 'system:dept:read';
const ROLE_CODES = ['WORKSHOP_MANAGER', 'DEPT_SUPERVISOR'];

async function main(): Promise<void> {
  const permission = await prisma.permission.findUnique({ where: { code: PERMISSION } });
  if (!permission) throw new Error(`permission ${PERMISSION} not found, run seed first`);

  for (const code of ROLE_CODES) {
    const role = await prisma.role.findUnique({ where: { code } });
    if (!role) {
      console.log(`  skip ${code}: role not found`);
      continue;
    }
    const result = await prisma.rolePermission.createMany({
      data: [{ roleId: role.id, permissionId: permission.id }],
      skipDuplicates: true,
    });
    const total = await prisma.rolePermission.count({ where: { roleId: role.id } });
    console.log(`  ${code}: granted=${result.count} permissions=${total}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());