/**
 * M6-20 收尾：给既有 Agent 客户端补授权新增的两个只读工具（election.list / election.result）。
 * 只做「追加 READ 授权」，不改动已有授权、不改客户端密钥、不动业务数据。
 * 用法：node scripts/m6-20-grant-election-tools.mjs [clientId...]   不带参数则处理 FlyknitBuddy 客户端
 */
import { PrismaClient } from '@prisma/client';

const TOOLS = ['election.list', 'election.result'];
const DEFAULT_CLIENTS = ['agt_bedf0aa5343f'];
const targets = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_CLIENTS;

const prisma = new PrismaClient();
try {
  for (const clientId of targets) {
    const client = await prisma.agentClient.findUnique({ where: { clientId } });
    if (!client) {
      console.log(`[skip] ${clientId} 不存在`);
      continue;
    }
    for (const toolName of TOOLS) {
      const existed = await prisma.agentToolGrant.findFirst({
        where: { agentClientId: client.id, toolName },
      });
      if (existed) {
        console.log(`[keep] ${clientId} ${toolName} 已授权（mode=${existed.mode}）`);
        continue;
      }
      await prisma.agentToolGrant.create({
        data: { agentClientId: client.id, toolName, mode: 'READ', allowSensitive: false },
      });
      console.log(`[add ] ${clientId} ${toolName} READ`);
    }
  }
} finally {
  await prisma.$disconnect();
}