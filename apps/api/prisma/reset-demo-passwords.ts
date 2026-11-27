/**
 * 开发环境演示账号口令重置（幂等）。
 * 口令规则与 README 中"演示账号"一致，上线前必须整体替换。
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const DEMO_ACCOUNTS: [string, string][] = [
  ['admin', 'Admin@2026'],
  ['hr01', 'Hr@2026'],
  ['mgr01', 'Mgr@2026'],
  ['leader01', 'Leader@2026'],
  ['worker01', 'Worker@2026'],
];

async function main() {
  for (const [username, plain] of DEMO_ACCOUNTS) {
    const hashed = await bcrypt.hash(plain, 10);
    await prisma.user.update({
      where: { username },
      data: { password: hashed, loginFailCount: 0, lockedUntil: null },
    });
    console.log(`reset ${username}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());