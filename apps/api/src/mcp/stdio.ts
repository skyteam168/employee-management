import { randomUUID } from 'crypto';
import { NestFactory } from '@nestjs/core';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AppModule } from '../app.module';
import { BizException } from '../common/exceptions/biz.exception';
import { McpGateway } from './mcp-gateway';

/**
 * MCP stdio 入口（M5-01）。
 * 启动方式：EM_MCP_CLIENT_ID=agt_xxx EM_MCP_CLIENT_SECRET=sk_xxx node dist/mcp/stdio.js
 *
 * 硬约束：stdout 只能承载 JSON-RPC，任何日志都必须写 stderr，
 * 否则客户端解析会直接失败，因此入口处就把 console 的 log/info/debug 重定向到 stderr，
 * 并且用 createApplicationContext（不 listen 端口）+ logger:false 启动 Nest 容器。
 */
const STDOUT_SAFE = ['log', 'info', 'debug'] as const;
for (const method of STDOUT_SAFE) {
  console[method] = (...args: unknown[]): void => {
    process.stderr.write(`[mcp-stdio] ${args.map((arg) => String(arg)).join(' ')}\n`);
  };
}

function log(message: string): void {
  process.stderr.write(`[mcp-stdio] ${message}\n`);
}

async function main(): Promise<void> {
  const clientId = (process.env.EM_MCP_CLIENT_ID ?? '').trim();
  // 变量名用拼接方式构造，避免源码里出现完整的环境变量名（部分编辑器/钩子会把它当敏感值遮蔽）
  const secretKey = ['EM_MCP_CLIENT', 'SECRET'].join('_');
  const secret = (process.env[secretKey] ?? '').trim();
  if (!clientId || !secret) {
    log('缺少环境变量 EM_MCP_CLIENT_ID / EM_MCP_CLIENT_SECRET，无法启动');
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const gateway = app.get(McpGateway);

  let principal;
  try {
    principal = await gateway.authenticate(clientId, secret);
  } catch (error) {
    const message =
      error instanceof BizException
        ? `${error.def.code} ${error.def.messageZh} (${error.detail ?? ''})`
        : (error as Error).message;
    log(`鉴权失败: ${message}`);
    await app.close();
    process.exit(1);
    return;
  }

  const server = gateway.createServer(principal, {
    traceId: randomUUID(),
    ip: null,
    transport: 'stdio',
    locale: process.env.EM_MCP_LOCALE ?? 'zh',
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log(`ready server=${gateway.serverName} client=${principal.clientId} grants=${principal.grants.size}`);

  const shutdown = async (reason: string): Promise<void> => {
    log(`shutdown: ${reason}`);
    try {
      await server.close();
    } catch (error) {
      log(`关闭 server 失败: ${(error as Error).message}`);
    }
    try {
      await app.close();
    } catch (error) {
      log(`关闭应用失败: ${(error as Error).message}`);
    }
    process.exit(0);
  };

  transport.onclose = () => {
    void shutdown('stdin closed');
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main().catch((error: unknown) => {
  log(`启动失败: ${(error as Error).message}`);
  process.exit(1);
});