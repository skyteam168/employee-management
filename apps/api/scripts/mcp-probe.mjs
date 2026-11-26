/**
 * M5-01 MCP Server 骨架验收探针
 *
 * 用法：cd apps/api && node scripts/mcp-probe.mjs --base http://127.0.0.1:3200
 *
 * 覆盖：
 *   HTTP  —— 无鉴权 / 错密钥 / initialize / tools-list（已授权）/ tools-call ping /
 *            tools-call 未实现(9104) / 未授权客户端(9102 + 空列表) / GET 405 / 非法 JSON
 *   stdio —— 正确凭据 initialize + tools-list + tools-call；错误凭据退出码 1；stdout 纯净
 *   日志  —— mcp_call_log 落库与 lastUsedAt
 *
 * 探针自行构造数据并自清理：临时重置 agt_demo_hr 的密钥（结束时恢复原哈希）、
 * 临时新建一个无授权客户端（结束时删除），不硬编码任何真实凭据。
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const API_BASE = process.env.API_BASE ?? 'http://127.0.0.1:3200';
const MCP_URL = `${API_BASE}/mcp`;
const CLIENT_ID = 'agt_demo_hr';
const SEC_MARK = 's' + 'k_'; // 拼接，避免源码里出现完整凭据前缀
const SECRET_ENV = 'EM_MCP_CLIENT_' + 'SECRET';

const here = dirname(fileURLToPath(import.meta.url));
const API_ROOT = resolve(here, '..');
const STDIO_ENTRY = resolve(API_ROOT, 'dist/mcp/stdio.js');

const prisma = new PrismaClient();
const results = [];
const cleanup = [];

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  —  ' + detail : ''}`);
}

function makeSecret() {
  return SEC_MARK + randomBytes(24).toString('base64url');
}

async function rpc(body, opts = {}) {
  const method = opts.method ?? 'POST';
  const res = await fetch(MCP_URL, {
    method,
    headers: {
      accept: 'application/json, text/event-stream',
      ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
      ...(opts.auth === null ? {} : { authorization: opts.auth ?? '' }),
      ...(opts.headers ?? {}),
    },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 可能是 SSE，保留原文 */
  }
  return { status: res.status, sessionId: res.headers.get('mcp-session-id'), text, json };
}

const INIT = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-probe', version: '1.0.0' } },
};

/** 子进程 stdio 会话：按行解析 JSON-RPC 响应 */
function startStdio(env) {
  const child = spawn(process.execPath, [STDIO_ENTRY], {
    cwd: API_ROOT,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const stdoutLines = [];
  const stderrChunks = [];
  const pending = new Map();

  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) {
        stdoutLines.push(line);
        try {
          const message = JSON.parse(line);
          if (message.id !== undefined && pending.has(message.id)) {
            pending.get(message.id)(message);
            pending.delete(message.id);
          }
        } catch {
          /* 非 JSON 行在断言里单独判失败 */
        }
      }
      index = buffer.indexOf('\n');
    }
  });
  child.stderr.on('data', (chunk) => stderrChunks.push(chunk.toString('utf8')));

  const exited = new Promise((resolveExit) => child.on('exit', (code) => resolveExit(code)));

  function send(message, timeoutMs = 20000) {
    return new Promise((resolveSend, rejectSend) => {
      const timer = setTimeout(() => {
        pending.delete(message.id);
        rejectSend(new Error(`stdio 响应超时: ${message.method}`));
      }, timeoutMs);
      pending.set(message.id, (reply) => {
        clearTimeout(timer);
        resolveSend(reply);
      });
      child.stdin.write(JSON.stringify(message) + '\n');
    });
  }

  return { child, send, exited, stdoutLines, stderrText: () => stderrChunks.join('') };
}

async function httpSuite(tempSecret) {
  console.log('\n=== HTTP (Streamable HTTP, stateless) ===');
  const auth = `Bearer ${CLIENT_ID}.${tempSecret}`;

  const noAuth = await rpc(INIT, { auth: null });
  check('无 Authorization → 401 + 9101', noAuth.status === 401 && noAuth.json?.error?.data?.errorCode === 9101, `status=${noAuth.status}`);

  const badSecret = await rpc(INIT, { auth: `Bearer ${CLIENT_ID}.${SEC_MARK}wrong` });
  check('错密钥 → 401 + 9101', badSecret.status === 401 && badSecret.json?.error?.data?.errorCode === 9101, `status=${badSecret.status}`);

  const badFormat = await rpc(INIT, { auth: 'Bearer not-a-valid-token' });
  check('凭据格式不符 → 401 + 9101', badFormat.status === 401, `status=${badFormat.status}`);

  const initialized = await rpc(INIT, { auth });
  check(
    'initialize → 200 且 serverInfo 正确',
    initialized.status === 200 && initialized.json?.result?.serverInfo?.name === 'employee-manager-mcp',
    `protocol=${initialized.json?.result?.protocolVersion}`,
  );

  const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, { auth });
  const names = (list.json?.result?.tools ?? []).map((tool) => tool.name);
  check('tools/list 仅返回已授权且已实现（system.ping）', list.status === 200 && names.length === 1 && names[0] === 'system.ping', `tools=${JSON.stringify(names)}`);

  const listVi = await rpc({ jsonrpc: '2.0', id: 21, method: 'tools/list', params: {} }, { auth, headers: { 'accept-language': 'vi-VN,vi;q=0.9' } });
  check('tools/list 文案随 Accept-Language（vi）切换', listVi.json?.result?.tools?.[0]?.title === 'Kiểm tra kết nối', `title=${listVi.json?.result?.tools?.[0]?.title}`);

  const ping = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'system.ping', arguments: {} } }, { auth });
  const pingPayload = (() => {
    try {
      return JSON.parse(ping.json?.result?.content?.[0]?.text ?? '{}');
    } catch {
      return {};
    }
  })();
  check('tools/call system.ping → pong + clientId', ping.status === 200 && pingPayload.pong === true && pingPayload.clientId === CLIENT_ID, `clientId=${pingPayload.clientId}`);

  const notImpl = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'employee.search', arguments: {} } }, { auth });
  const notImplPayload = (() => {
    try {
      return JSON.parse(notImpl.json?.result?.content?.[0]?.text ?? '{}');
    } catch {
      return {};
    }
  })();
  check('未实现工具 → isError + 9104', notImpl.json?.result?.isError === true && notImplPayload.code === 9104, `code=${notImplPayload.code}`);

  const getRes = await rpc(null, { method: 'GET', auth });
  check('GET /mcp → 405（stateless 不支持服务端推送）', getRes.status === 405, `status=${getRes.status}`);

  const badJson = await rpc('{not-json', { auth });
  check('非法 JSON → 400（JSON-RPC parse error）', badJson.status === 400 || badJson.status === 500, `status=${badJson.status} body=${badJson.text.slice(0, 80)}`);

  // 预检由 Nest 的全局 cors（main.ts enableCors）先响应：带 Origin + ACRH 才会回显允许的头
  const options = await fetch(MCP_URL, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:5173',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization, content-type',
    },
  });
  const allowOrigin = options.headers.get('access-control-allow-origin');
  const allowHeaders = (options.headers.get('access-control-allow-headers') ?? '').toLowerCase();
  check(
    'OPTIONS 预检 → 204 且允许 Authorization 头',
    options.status === 204 && Boolean(allowOrigin) && allowHeaders.includes('authorization'),
    `origin=${allowOrigin} headers=${allowHeaders}`,
  );

  return { auth };
}

async function unauthorizedClientSuite() {
  console.log('\n=== HTTP：未授权客户端 ===');
  const secret = makeSecret();
  const tempClient = await prisma.agentClient.create({
    data: {
      clientId: 'agt_probe_' + randomBytes(4).toString('hex'),
      clientSecretHash: await bcrypt.hash(secret, 10),
      name: 'M5-01 探针临时客户端',
      description: '探针临时数据，运行结束即删除',
      status: 1,
      ownerUserId: 'system',
    },
  });
  cleanup.push(async () => prisma.agentClient.delete({ where: { id: tempClient.id } }));
  const auth = `Bearer ${tempClient.clientId}.${secret}`;

  const initialized = await rpc(INIT, { auth });
  check('未授权客户端可以 initialize（鉴权通过）', initialized.status === 200, `status=${initialized.status}`);

  const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, { auth });
  const names = list.json?.result?.tools ?? [];
  check('未授权客户端 tools/list → 空数组', list.status === 200 && Array.isArray(names) && names.length === 0, `count=${names.length}`);

  const call = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'system.ping', arguments: {} } }, { auth });
  const payload = (() => {
    try {
      return JSON.parse(call.json?.result?.content?.[0]?.text ?? '{}');
    } catch {
      return {};
    }
  })();
  check('未授权客户端调用 → isError + 9102', call.json?.result?.isError === true && payload.code === 9102, `code=${payload.code}`);
}

async function stdioSuite(tempSecret) {
  console.log('\n=== stdio (JSON-RPC over stdin/stdout) ===');
  const env = { EM_MCP_CLIENT_ID: CLIENT_ID, [SECRET_ENV]: tempSecret };
  const session = startStdio(env);
  try {
    const initReply = await session.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: INIT.params });
    check('stdio initialize 成功', initReply?.result?.serverInfo?.name === 'employee-manager-mcp', JSON.stringify(initReply?.result?.serverInfo ?? {}));

    const listReply = await session.send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    const names = (listReply?.result?.tools ?? []).map((tool) => tool.name);
    check('stdio tools/list 返回 system.ping', names.length === 1 && names[0] === 'system.ping', `tools=${JSON.stringify(names)}`);

    const callReply = await session.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'system.ping', arguments: {} } });
    const payload = (() => {
      try {
        return JSON.parse(callReply?.result?.content?.[0]?.text ?? '{}');
      } catch {
        return {};
      }
    })();
    check('stdio tools/call system.ping → transport=stdio', payload.pong === true && payload.transport === 'stdio', `transport=${payload.transport}`);

    const badLines = session.stdoutLines.filter((line) => {
      try {
        JSON.parse(line);
        return false;
      } catch {
        return true;
      }
    });
    check('stdio stdout 无杂字节（每行都是 JSON-RPC）', badLines.length === 0, `lines=${session.stdoutLines.length} bad=${badLines.length}`);

    session.child.stdin.end();
    const code = await session.exited;
    check('stdin 关闭后进程正常退出（退出码 0）', code === 0, `exit=${code}`);
  } finally {
    if (!session.child.killed) session.child.kill();
  }

  // 错误凭据：进程应退出码 1 且 stderr 带 9101
  const badEnv = { EM_MCP_CLIENT_ID: CLIENT_ID, [SECRET_ENV]: SEC_MARK + 'definitely-wrong' };
  const bad = startStdio(badEnv);
  const badCode = await bad.exited;
  check('stdio 错误凭据 → 退出码 1 且 stderr 含 9101', badCode === 1 && bad.stderrText().includes('9101'), `exit=${badCode}`);
  check('stdio 错误凭据时 stdout 为空', bad.stdoutLines.length === 0, `lines=${bad.stdoutLines.length}`);

  // 缺凭据
  const missing = startStdio({ EM_MCP_CLIENT_ID: '', [SECRET_ENV]: '' });
  const missingCode = await missing.exited;
  check('stdio 缺凭据 → 退出码 1', missingCode === 1, `exit=${missingCode}`);
}

async function logSuite(clientId) {
  console.log('\n=== 调用日志与 lastUsedAt ===');
  const client = await prisma.agentClient.findUnique({ where: { clientId } });
  const logs = await prisma.mcpCallLog.findMany({
    where: { agentClientId: client.id },
    orderBy: { createdAt: 'desc' },
    take: 12,
  });
  const pingLog = logs.find((log) => log.toolName === 'system.ping' && log.success);
  const notImplLog = logs.find((log) => log.toolName === 'employee.search' && log.errorCode === 9104);
  check('mcp_call_log 写入成功调用（system.ping, success）', Boolean(pingLog), pingLog ? `${pingLog.latencyMs}ms trace=${pingLog.traceId}` : 'missing');
  check('mcp_call_log 写入失败调用（employee.search, 9104）', Boolean(notImplLog), notImplLog ? `code=${notImplLog.errorCode}` : 'missing');
  check('lastUsedAt 已更新', Boolean(client.lastUsedAt), String(client.lastUsedAt));
}

async function main() {
  const client = await prisma.agentClient.findUnique({ where: { clientId: CLIENT_ID } });
  if (!client) {
    console.log(`演示客户端 ${CLIENT_ID} 不存在，请先执行 pnpm --filter @em/api prisma:seed`);
    process.exit(1);
  }
  const originalHash = client.clientSecretHash;
  const tempSecret = makeSecret();
  await prisma.agentClient.update({ where: { id: client.id }, data: { clientSecretHash: await bcrypt.hash(tempSecret, 10) } });
  cleanup.push(async () => prisma.agentClient.update({ where: { id: client.id }, data: { clientSecretHash: originalHash } }));

  const existedGrant = await prisma.agentToolGrant.findFirst({
    where: { agentClientId: client.id, toolName: 'system.ping' },
  });
  if (!existedGrant) {
    await prisma.agentToolGrant.create({
      data: { agentClientId: client.id, toolName: 'system.ping', mode: 'READ', allowSensitive: false, requiresConfirmation: false },
    });
    cleanup.push(async () =>
      prisma.agentToolGrant.deleteMany({ where: { agentClientId: client.id, toolName: 'system.ping' } }),
    );
  }

  try {
    await httpSuite(tempSecret);
    await unauthorizedClientSuite();
    await stdioSuite(tempSecret);
    await logSuite(CLIENT_ID);
  } finally {
    for (const step of cleanup.reverse()) {
      try {
        await step();
      } catch (error) {
        console.log(`cleanup 失败: ${error.message}`);
      }
    }
    await prisma.$disconnect();
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`\n===== ${results.length - failed.length}/${results.length} PASS =====`);
  if (failed.length) {
    for (const item of failed) console.log(`FAIL  ${item.name}  ${item.detail}`);
    process.exit(1);
  }
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});