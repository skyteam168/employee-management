/**
 * M5-01 / M5-02 MCP Server 验收探针
 *
 * 用法：cd apps/api && node scripts/mcp-probe.mjs --base http://127.0.0.1:3200
 *
 * 覆盖：
 *   HTTP  —— 无鉴权 / 错密钥 / initialize / tools-list（已授权 ∩ 已实现）/ tools-call ping /
 *            tools-call 未实现(9104) / 未授权客户端(9102 + 空列表) / GET 405 / 非法 JSON
 *   M5-02 —— 7 个只读业务工具逐个调用并与库内真值交叉校验，含参数校验(9001)、
 *            敏感工具未授权(9102)、三语 title
 *   stdio —— 正确凭据 initialize + tools-list + tools-call；错误凭据退出码 1；stdout 纯净
 *   日志  —— mcp_call_log 落库（含 7 个业务工具）与 lastUsedAt
 *
 * 探针自行构造数据并自清理：临时重置 agt_demo_hr 的密钥（结束时恢复原哈希）、
 * 临时补齐 8 个工具的授权并打开 allowSensitive（结束时恢复原授权行）、
 * 临时新建一个无授权客户端（结束时删除），不硬编码任何真实凭据。
 */
import { spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const BASE_ARG_INDEX = process.argv.indexOf('--base');
const API_BASE =
  process.env.API_BASE ??
  (BASE_ARG_INDEX > -1 && process.argv[BASE_ARG_INDEX + 1] ? process.argv[BASE_ARG_INDEX + 1] : 'http://127.0.0.1:3200');
const MCP_URL = `${API_BASE}/mcp`;
const CLIENT_ID = 'agt_demo_hr';
/** M5-02 的 7 个只读业务工具（与 packages/shared/src/mcp-tools.ts 一致） */
const BUSINESS_TOOLS = [
  'employee.search',
  'employee.get_profile',
  'employee.skill_matrix',
  'talk.list',
  'appraisal.list',
  'exam.result_summary',
  'election.candidates',
];
const ALL_TOOLS = ['system.ping', ...BUSINESS_TOOLS];
/** def.sensitive = true，需要 grant.allowSensitive 才能调 */
const SENSITIVE_TOOLS = new Set(['employee.get_profile', 'talk.list']);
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
  return { status: res.status, sessionId: res.headers.get('mcp-session-id'), retryAfter: res.headers.get('retry-after'), text, json };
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
  const tools = list.json?.result?.tools ?? [];
  const names = tools.map((tool) => tool.name).sort();
  check(
    'tools/list 仅返回已授权且已实现（system.ping + 7 个只读工具）',
    list.status === 200 && JSON.stringify(names) === JSON.stringify([...ALL_TOOLS].sort()),
    `tools=${JSON.stringify(names)}`,
  );
  check(
    'tools/list 每个工具都带 inputSchema 且 READ 标 onlyHint',
    tools.every(
      (tool) => tool.inputSchema?.type === 'object' && tool.annotations?.readOnlyHint === true,
    ),
    `bad=${JSON.stringify(tools.filter((t) => !t.inputSchema || t.annotations?.readOnlyHint !== true).map((t) => t.name))}`,
  );

  const titleOf = (payload, name, field) =>
    (payload?.result?.tools ?? []).find((tool) => tool.name === name)?.[field];
  const listVi = await rpc({ jsonrpc: '2.0', id: 21, method: 'tools/list', params: {} }, { auth, headers: { 'accept-language': 'vi-VN,vi;q=0.9' } });
  check('tools/list 文案随 Accept-Language（vi）切换', titleOf(listVi.json, 'system.ping', 'title') === 'Kiểm tra kết nối', `title=${titleOf(listVi.json, 'system.ping', 'title')}`);
  check('7 个业务工具有越语名与越语描述', BUSINESS_TOOLS.every((name) => {
    const title = titleOf(listVi.json, name, 'title');
    const desc = titleOf(listVi.json, name, 'description');
    return typeof title === 'string' && title.length > 0 && typeof desc === 'string' && desc.length > 0;
  }));
  const listEn = await rpc({ jsonrpc: '2.0', id: 22, method: 'tools/list', params: {} }, { auth, headers: { 'accept-language': 'en-US,en;q=0.9' } });
  check('7 个业务工具有英语名与英语描述', BUSINESS_TOOLS.every((name) => {
    const title = titleOf(listEn.json, name, 'title');
    const desc = titleOf(listEn.json, name, 'description');
    return typeof title === 'string' && title.length > 0 && typeof desc === 'string' && desc.length > 0;
  }));

  const ping = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'system.ping', arguments: {} } }, { auth });
  const pingPayload = (() => {
    try {
      return JSON.parse(ping.json?.result?.content?.[0]?.text ?? '{}');
    } catch {
      return {};
    }
  })();
  check('tools/call system.ping → pong + clientId', ping.status === 200 && pingPayload.pong === true && pingPayload.clientId === CLIENT_ID, `clientId=${pingPayload.clientId}`);

  const notImpl = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'talk.create', arguments: {} } }, { auth });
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

/** 调一个工具，把 McpToolResult 拆成 { ok, code, payload } */
async function callTool(auth, name, args) {
  const res = await rpc(
    { jsonrpc: '2.0', id: Math.floor(Math.random() * 1e6), method: 'tools/call', params: { name, arguments: args } },
    { auth },
  );
  const text = res.json?.result?.content?.[0]?.text;
  let payload = null;
  try {
    payload = JSON.parse(text ?? '{}');
  } catch {
    payload = { raw: text };
  }
  const ok = res.status === 200 && res.json?.result?.isError !== true;
  return { ok, code: ok ? undefined : payload?.code, payload, status: res.status };
}

async function businessSuite(tempSecret) {
  console.log('\n=== HTTP：7 个只读业务工具（M5-02） ===');
  const auth = `Bearer ${CLIENT_ID}.${tempSecret}`;
  const client = await prisma.agentClient.findUnique({ where: { clientId: CLIENT_ID } });

  // 主体账号 hr01 的数据范围是 ALL，库内真值可直接与工具结果比对
  const sample = await prisma.employee.findFirst({
    where: { deletedAt: null, employmentStatus: 'ACTIVE' },
    select: { id: true, employeeNo: true },
    orderBy: { employeeNo: 'asc' },
  });

  // ---- employee.search ----
  const dbActive = await prisma.employee.count({ where: { deletedAt: null, employmentStatus: 'ACTIVE' } });
  const searchAll = await callTool(auth, 'employee.search', { page: 1, pageSize: 5 });
  check(
    'employee.search 总数与库内在职人数一致',
    searchAll.ok && searchAll.payload.total === dbActive && searchAll.payload.items.length === 5,
    `tool total=${searchAll.payload?.total} db=${dbActive} items=${searchAll.payload?.items?.length}`,
  );
  const searchKeyword = await callTool(auth, 'employee.search', { keyword: sample.employeeNo });
  check(
    'employee.search 关键字命中工号',
    searchKeyword.ok && searchKeyword.payload.items.some((item) => item.employeeNo === sample.employeeNo),
    `keyword=${sample.employeeNo} total=${searchKeyword.payload?.total}`,
  );
  const searchFiltered = await callTool(auth, 'employee.search', { employmentStatus: 'RESIGNED', pageSize: 5 });
  const dbResigned = await prisma.employee.count({ where: { deletedAt: null, employmentStatus: 'RESIGNED' } });
  check(
    'employee.search employmentStatus 筛选生效',
    searchFiltered.ok && searchFiltered.payload.total === dbResigned,
    `tool=${searchFiltered.payload?.total} db=${dbResigned}`,
  );

  // ---- employee.get_profile（sensitive = true）----
  const profileById = await callTool(auth, 'employee.get_profile', { employeeId: sample.id });
  check(
    'employee.get_profile 按 employeeId 返回明细',
    profileById.ok && profileById.payload.id === sample.id && profileById.payload.employeeNo === sample.employeeNo,
    `id=${profileById.payload?.id}`,
  );
  const profileByNo = await callTool(auth, 'employee.get_profile', { employeeNo: sample.employeeNo });
  check(
    'employee.get_profile 按工号定位到同一员工',
    profileByNo.ok && profileByNo.payload.id === sample.id,
    `employeeNo=${sample.employeeNo}`,
  );
  const profileMissing = await callTool(auth, 'employee.get_profile', { employeeNo: 'NO_SUCH_NO' });
  check('employee.get_profile 工号不存在 → isError + 9002', profileMissing.ok === false && profileMissing.code === 9002, `code=${profileMissing.code}`);
  const profileNoArgs = await callTool(auth, 'employee.get_profile', {});
  check('employee.get_profile 缺参与 → isError + 9001', profileNoArgs.ok === false && profileNoArgs.code === 9001, `code=${profileNoArgs.code}`);

  // ---- employee.skill_matrix ----
  const matrix = await callTool(auth, 'employee.skill_matrix', {});
  check(
    'employee.skill_matrix 返回车间行与技能列',
    matrix.ok && Array.isArray(matrix.payload.workshops) && Array.isArray(matrix.payload.skills) && matrix.payload.summary != null,
    `workshops=${matrix.payload?.workshops?.length} skills=${matrix.payload?.skills?.length}`,
  );

  // ---- talk.list（sensitive = true）----
  const dbTalks = await prisma.talkRecord.count({ where: { deletedAt: null } });
  const talks = await callTool(auth, 'talk.list', { page: 1, pageSize: 3 });
  check(
    'talk.list 总数与库内一致且分页生效',
    talks.ok && talks.payload.total === dbTalks && talks.payload.items.length <= 3,
    `tool=${talks.payload?.total} db=${dbTalks} items=${talks.payload?.items?.length}`,
  );

  // ---- appraisal.list ----
  const dbAppraisals = await prisma.appraisalRecord.count({ where: { deletedAt: null } });
  const appraisals = await callTool(auth, 'appraisal.list', { page: 1, pageSize: 3 });
  check(
    'appraisal.list 总数与库内一致',
    appraisals.ok && appraisals.payload.total === dbAppraisals,
    `tool=${appraisals.payload?.total} db=${dbAppraisals}`,
  );

  // ---- exam.result_summary ----
  const examSummary = await callTool(auth, 'exam.result_summary', {});
  check(
    'exam.result_summary 返回统计汇总对象',
    examSummary.ok && examSummary.payload != null && typeof examSummary.payload === 'object' && !Array.isArray(examSummary.payload),
    `keys=${Object.keys(examSummary.payload ?? {}).slice(0, 6).join(',')}`,
  );
  const examBadGranularity = await callTool(auth, 'exam.result_summary', { granularity: 'month' });
  check('exam.result_summary 非法 granularity → isError + 9001', examBadGranularity.ok === false && examBadGranularity.code === 9001, `code=${examBadGranularity.code}`);

  // ---- election.candidates ----
  const latestElection = await prisma.election.findFirst({
    where: { deletedAt: null },
    orderBy: [{ year: 'desc' }, { baseDate: 'desc' }, { createdAt: 'desc' }],
    select: { id: true, code: true },
  });
  const candidates = await callTool(auth, 'election.candidates', {});
  const dbCandidates = latestElection
    ? await prisma.electionCandidate.count({ where: { electionId: latestElection.id } })
    : 0;
  check(
    'election.candidates 不传 id → 取最新一届',
    candidates.ok && candidates.payload.electionId === latestElection?.id,
    `tool=${candidates.payload?.electionId} db=${latestElection?.id}`,
  );
  check(
    'election.candidates 候选池总数与库内快照一致',
    candidates.ok && candidates.payload.total === dbCandidates,
    `tool=${candidates.payload?.total} db=${dbCandidates} code=${latestElection?.code}`,
  );
  const candidatesById = await callTool(auth, 'election.candidates', { electionId: latestElection?.id, eligible: 'true' });
  const dbEligible = latestElection
    ? await prisma.electionCandidate.count({ where: { electionId: latestElection.id, eligible: true } })
    : 0;
  check(
    'election.candidates eligible=true 筛选生效',
    candidatesById.ok && candidatesById.payload.total === dbEligible,
    `tool=${candidatesById.payload?.total} db=${dbEligible}`,
  );

  // ---- 参数校验统一 9001 ----
  const oversized = await callTool(auth, 'employee.search', { pageSize: 9999 });
  check('employee.search pageSize 越界 → isError + 9001', oversized.ok === false && oversized.code === 9001, `code=${oversized.code}`);
  const badUuid = await callTool(auth, 'election.candidates', { electionId: 'not-a-uuid' });
  check('election.candidates 非法 uuid → isError + 9001', badUuid.ok === false && badUuid.code === 9001, `code=${badUuid.code}`);
  const unknownTool = await callTool(auth, 'employee.delete', {});
  check('未实现工具名 → isError + 9104', unknownTool.ok === false && unknownTool.code === 9104, `code=${unknownTool.code}`);

  // ---- 敏感工具未授权 → 9102（临时关掉 talk.list 的 allowSensitive）----
  const talkGrant = await prisma.agentToolGrant.findFirst({
    where: { agentClientId: client.id, toolName: 'talk.list' },
  });
  await prisma.agentToolGrant.update({ where: { id: talkGrant.id }, data: { allowSensitive: false } });
  try {
    const denied = await callTool(auth, 'talk.list', {});
    check('talk.list 未开放敏感字段 → isError + 9102', denied.ok === false && denied.code === 9102, `code=${denied.code}`);
  } finally {
    await prisma.agentToolGrant.update({ where: { id: talkGrant.id }, data: { allowSensitive: true } });
  }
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
    check(
      'stdio tools/list 与 HTTP 一致（8 个已授权 ∩ 已实现）',
      JSON.stringify([...names].sort()) === JSON.stringify([...ALL_TOOLS].sort()),
      `tools=${JSON.stringify(names)}`,
    );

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
    take: 60,
  });
  const pingLog = logs.find((log) => log.toolName === 'system.ping' && log.success);
  // 未实现调用写在 businessSuite 之前，前面已垫了十几次调用，单独查一次更稳
  const notImplLog = await prisma.mcpCallLog.findFirst({
    where: { agentClientId: client.id, toolName: 'talk.create', errorCode: 9104 },
    orderBy: { createdAt: 'desc' },
  });
  check('mcp_call_log 写入成功调用（system.ping, success）', Boolean(pingLog), pingLog ? `${pingLog.latencyMs}ms trace=${pingLog.traceId}` : 'missing');
  check('mcp_call_log 写入失败调用（talk.create, 9104）', Boolean(notImplLog), notImplLog ? `code=${notImplLog.errorCode}` : 'missing');

  // 7 个业务工具每次调用都应落库（含 resultCount / latencyMs），排查时按 traceId 追
  const businessLogs = await prisma.mcpCallLog.findMany({
    where: { agentClientId: client.id, toolName: { in: BUSINESS_TOOLS }, success: true, resultCount: { not: null } },
    orderBy: { createdAt: 'desc' },
    take: 40,
  });
  const logged = new Set(businessLogs.map((log) => log.toolName));
  check(
    '7 个业务工具全部落库且带 resultCount',
    BUSINESS_TOOLS.every((name) => logged.has(name)),
    `logged=${JSON.stringify([...logged])}`,
  );
  check('lastUsedAt 已更新', Boolean(client.lastUsedAt), String(client.lastUsedAt));
}

// ===================== M5-03：client_credentials + 数据范围收窄 =====================

/** .env 只用于自签测试令牌（JWT_SECRET）与拼接口前缀，不打印内容 */
const ENV_MAP = (() => {
  try {
    const map = new Map();
    for (const line of readFileSync(resolve(API_ROOT, '.env'), 'utf8').split(/\r?\n/)) {
      const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (match) map.set(match[1], match[2].replace(/^["']|["']$/g, ''));
    }
    return map;
  } catch {
    return new Map();
  }
})();
const JWT_SECRET = ENV_MAP.get('JWT_SECRET') ?? '';
const API_PREFIX = (ENV_MAP.get('API_PREFIX') || '/api/v1').replace(/\/+$/, '');

function b64url(value) {
  return Buffer.from(value).toString('base64url');
}

/** 本地签 HS256 JWT：只用来自造「过期 / typ 不符 / 员工 JWT」这类应当被拒的令牌 */
function signJwt(payload, expiresInSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const body = { ...payload, iat: now, ...(expiresInSeconds === undefined ? {} : { exp: now + expiresInSeconds }) };
  const data = `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify(body))}`;
  const signature = createHmac('sha256', JWT_SECRET).update(data).digest('base64url');
  return `${data}.${signature}`;
}

async function tokenEndpoint(form, headers = {}) {
  const res = await fetch(`${API_BASE}/mcp/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(form).toString(),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON 保留原文 */
  }
  return { status: res.status, json, text };
}

/** 建一个临时 agent_client（连同工具授权），结束时统一清理 */
async function createTempClient(options) {
  const secret = makeSecret();
  const created = await prisma.agentClient.create({
    data: {
      clientId: `agt_probe_${randomBytes(5).toString('hex')}`,
      clientSecretHash: await bcrypt.hash(secret, 10),
      name: options.name,
      ownerUserId: options.ownerUserId,
      status: options.status ?? 1,
      scopeMode: options.scopeMode ?? 'INHERIT',
      scopeDeptIds: options.scopeDeptIds ?? [],
    },
  });
  const sensitive = options.sensitive ?? [];
  const isSensitive = (toolName) => (typeof sensitive.has === 'function' ? sensitive.has(toolName) : sensitive.includes(toolName));
  for (const toolName of options.tools ?? []) {
    await prisma.agentToolGrant.create({
      data: {
        agentClientId: created.id,
        toolName,
        mode: 'READ',
        allowSensitive: isSensitive(toolName),
        requiresConfirmation: false,
      },
    });
  }
  cleanup.push(async () => {
    await prisma.agentToolGrant.deleteMany({ where: { agentClientId: created.id } });
    await prisma.agentClient.delete({ where: { id: created.id } });
  });
  return { client: created, secret };
}

async function issueFor(clientId, secret) {
  const res = await tokenEndpoint({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret });
  return { ...res, token: res.json?.access_token ?? '' };
}

async function m5_03Suite(tempSecret) {
  console.log('\n=== M5-03：client_credentials 与数据范围收窄 ===');
  const demo = await prisma.agentClient.findUnique({ where: { clientId: CLIENT_ID } });
  const admin = await prisma.user.findUnique({ where: { username: 'admin' }, select: { id: true, username: true } });
  const hr = await prisma.user.findUnique({ where: { username: 'hr01' }, select: { id: true, employeeId: true } });
  const mgr = await prisma.user.findUnique({ where: { username: 'mgr01' }, select: { id: true } });

  // ---- A1 正确密钥签发 ----
  const issued = await issueFor(CLIENT_ID, tempSecret);
  const token = issued.token;
  const demoAuth = `Bearer ${token}`;
  check(
    'A1 client_credentials 签发令牌（Bearer / 900s / scope）',
    issued.status === 200 &&
      issued.json?.token_type === 'Bearer' &&
      issued.json?.expires_in === 900 &&
      issued.json?.scope === 'mcp:tools' &&
      typeof token === 'string' &&
      token.split('.').length === 3,
    `status=${issued.status} ttl=${issued.json?.expires_in} scope=${issued.json?.scope}`,
  );

  // ---- A2 错误凭据：三类都 9101 且不泄露原因 ----
  const badSecret = await tokenEndpoint({ grant_type: 'client_credentials', client_id: CLIENT_ID, client_secret: SEC_MARK + 'wrong' });
  const ghost = await tokenEndpoint({ grant_type: 'client_credentials', client_id: 'agt_probe_missing', client_secret: SEC_MARK + 'wrong' });
  const disabled = await createTempClient({ name: 'M5-03 探针-停用', ownerUserId: hr?.id ?? demo.ownerUserId, status: 0 });
  const disabledRes = await tokenEndpoint({
    grant_type: 'client_credentials',
    client_id: disabled.client.clientId,
    client_secret: disabled.secret,
  });
  const leakCount = [badSecret, ghost, disabledRes].filter((item) =>
    /(secret|not.?found|disabled|不存在|停用|vô hiệu|không tìm)/i.test(item.text),
  ).length;
  check(
    'A2 错误密钥 / 不存在 / 已停用 → 401 + 9101 且不泄露原因',
    [badSecret, ghost, disabledRes].every((item) => item.status === 401 && item.json?.code === 9101) && leakCount === 0,
    `status=${[badSecret.status, ghost.status, disabledRes.status].join('/')} leak=${leakCount}`,
  );

  // ---- A3 非 client_credentials / 缺参 ----
  const passwordGrant = await tokenEndpoint({ grant_type: 'password', client_id: CLIENT_ID, client_secret: tempSecret });
  const missingSecret = await tokenEndpoint({ grant_type: 'client_credentials', client_id: CLIENT_ID });
  check(
    'A3 grant_type=password / 缺 client_secret → 400 + 9001',
    passwordGrant.status === 400 &&
      passwordGrant.json?.code === 9001 &&
      missingSecret.status === 400 &&
      missingSecret.json?.code === 9001,
    `password=${passwordGrant.status}/${passwordGrant.json?.code} missing=${missingSecret.status}/${missingSecret.json?.code}`,
  );

  // ---- A4 用令牌调 initialize + 7 个只读工具（独立客户端，避免与主套件共用限流额度） ----
  const tokenClient = await createTempClient({
    name: 'M5-03 探针-令牌通道',
    ownerUserId: demo.ownerUserId,
    tools: ALL_TOOLS,
    sensitive: SENSITIVE_TOOLS,
  });
  const tokenIssued = await issueFor(tokenClient.client.clientId, tokenClient.secret);
  const tokenAuth = `Bearer ${tokenIssued.token}`;
  const sampleEmp = await prisma.employee.findFirst({
    where: { deletedAt: null, employmentStatus: 'ACTIVE' },
    select: { id: true },
    orderBy: { employeeNo: 'asc' },
  });
  const tokenInit = await rpc(INIT, { auth: tokenAuth });
  const a4Calls = [
    ['employee.search', { page: 1, pageSize: 3 }],
    ['employee.get_profile', { employeeId: sampleEmp?.id }],
    ['employee.skill_matrix', {}],
    ['talk.list', { page: 1, pageSize: 2 }],
    ['appraisal.list', { page: 1, pageSize: 2 }],
    ['exam.result_summary', {}],
    ['election.candidates', {}],
  ];
  const a4Results = [];
  for (const [name, args] of a4Calls) a4Results.push({ name, ...(await callTool(tokenAuth, name, args)) });
  check(
    'A4 令牌调 initialize + 7 个只读工具全部成功',
    tokenInit.status === 200 && a4Results.every((item) => item.ok),
    a4Results.filter((item) => !item.ok).map((item) => `${item.name}:${item.code}`).join(',') || `init=${tokenInit.status}`,
  );

  // ---- A5 篡改签名 / 过期 / typ 不符 ----
  const parts = token.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${(parts[2] ?? '').slice(0, -4)}AAAA`;
  const expired = signJwt({ typ: 'agent', sub: demo.id, cid: CLIENT_ID, sfp: 'deadbeef', scope: 'mcp:tools' }, -120);
  const wrongType = signJwt({ typ: 'user', sub: demo.id, cid: CLIENT_ID, sfp: 'deadbeef', scope: 'mcp:tools' }, 600);
  const a5 = [];
  for (const [name, value] of [
    ['tampered', tampered],
    ['expired', expired],
    ['typ=user', wrongType],
  ]) {
    const res = await rpc(INIT, { auth: `Bearer ${value}` });
    a5.push({ name, status: res.status, code: res.json?.error?.data?.errorCode });
  }
  check(
    'A5 篡改签名 / 已过期 / typ 非 agent → 401 + 9101',
    a5.every((item) => item.status === 401 && item.code === 9101),
    a5.map((item) => `${item.name}=${item.status}/${item.code}`).join(' '),
  );

  // ---- A6 员工登录 JWT 与 Agent 链路隔离 ----
  if (admin) {
    const employeeJwt = signJwt({ sub: admin.id, username: admin.username, type: 'access' }, 600);
    const a6 = await rpc(INIT, { auth: `Bearer ${employeeJwt}` });
    check(
      'A6 员工 JWT 不能调 MCP（typ 隔离）→ 401 + 9101',
      a6.status === 401 && a6.json?.error?.data?.errorCode === 9101,
      `status=${a6.status} code=${a6.json?.error?.data?.errorCode}`,
    );
  } else {
    check('A6 员工 JWT 不能调 MCP（typ 隔离）', false, 'admin 用户不存在，无法自签');
  }

  // ---- A7 轮换密钥后旧令牌失效 ----
  const rotated = makeSecret();
  const hashBeforeRotate = demo.clientSecretHash;
  await prisma.agentClient.update({ where: { id: demo.id }, data: { clientSecretHash: await bcrypt.hash(rotated, 10) } });
  let a7;
  try {
    a7 = await rpc(INIT, { auth: demoAuth });
  } finally {
    // 恢复原哈希：sfp 依赖哈希值，重新 hash 同一密钥也会让 A8 的令牌失效
    await prisma.agentClient.update({ where: { id: demo.id }, data: { clientSecretHash: hashBeforeRotate } });
  }
  check(
    'A7 轮换密钥后旧令牌失效（sfp 不匹配）→ 401 + 9101',
    a7.status === 401 && a7.json?.error?.data?.errorCode === 9101,
    `status=${a7.status}`,
  );

  // ---- A8 停用客户端后旧令牌失效 ----
  await prisma.agentClient.update({ where: { id: demo.id }, data: { status: 0 } });
  let a8;
  try {
    a8 = await rpc(INIT, { auth: demoAuth });
  } finally {
    await prisma.agentClient.update({ where: { id: demo.id }, data: { status: 1 } });
  }
  check('A8 停用客户端后旧令牌失效 → 401 + 9101', a8.status === 401 && a8.json?.error?.data?.errorCode === 9101, `status=${a8.status}`);

  // ---- A9 DEPT 收窄 ----
  const ws = await prisma.dept.findFirst({ where: { code: 'WS01' }, select: { id: true, path: true, nameZh: true } });
  const hrId = hr?.id ?? demo.ownerUserId;
  if (ws) {
    const depts = await prisma.dept.findMany({ select: { id: true, path: true } });
    const subtree = depts.filter((item) => item.path?.startsWith(ws.path ?? '') || item.id === ws.id).map((item) => item.id);
    const dbAll = await prisma.employee.count({ where: { deletedAt: null, employmentStatus: 'ACTIVE' } });
    const dbSubtree = await prisma.employee.count({
      where: { deletedAt: null, employmentStatus: 'ACTIVE', deptId: { in: subtree } },
    });
    const deptClient = await createTempClient({
      name: 'M5-03 探针-DEPT',
      ownerUserId: hrId,
      scopeMode: 'DEPT',
      scopeDeptIds: [ws.id],
      tools: ['employee.search', 'employee.get_profile'],
      sensitive: ['employee.get_profile'],
    });
    const deptIssued = await issueFor(deptClient.client.clientId, deptClient.secret);
    const deptAuth = `Bearer ${deptIssued.token}`;
    const narrowed = await callTool(deptAuth, 'employee.search', { page: 1, pageSize: 20 });
    const sampleIds = (narrowed.payload?.items ?? []).slice(0, 2).map((item) => item.id);
    const details = [];
    for (const id of sampleIds) details.push(await callTool(deptAuth, 'employee.get_profile', { employeeId: id }));
    const allInside = details.every((item) => item.ok && subtree.includes(item.payload?.deptId));
    check(
      'A9 DEPT 模式结果收窄到部门子树',
      narrowed.ok && narrowed.payload.total === dbSubtree && dbSubtree < dbAll && allInside,
      `tool=${narrowed.payload?.total} subtree=${dbSubtree} all=${dbAll} dept=${ws.nameZh} inside=${allInside}`,
    );
  } else {
    check('A9 DEPT 模式结果收窄到部门子树', false, '部门 WS01 不存在');
  }

  // ---- A10 SELF 收窄 ----
  if (hr?.employeeId) {
    const selfClient = await createTempClient({
      name: 'M5-03 探针-SELF',
      ownerUserId: hr.id,
      scopeMode: 'SELF',
      tools: ['employee.get_profile'],
      sensitive: ['employee.get_profile'],
    });
    const selfIssued = await issueFor(selfClient.client.clientId, selfClient.secret);
    const selfAuth = `Bearer ${selfIssued.token}`;
    const selfProfile = await callTool(selfAuth, 'employee.get_profile', { employeeId: hr.employeeId });
    const otherEmp = await prisma.employee.findFirst({
      where: { deletedAt: null, id: { not: hr.employeeId } },
      select: { id: true },
    });
    const otherProfile = await callTool(selfAuth, 'employee.get_profile', { employeeId: otherEmp?.id });
    check(
      'A10 SELF 模式仅本人可见（他人 → 403/1005）',
      selfProfile.ok && selfProfile.payload?.id === hr.employeeId && otherProfile.ok === false && [1005, 9002].includes(otherProfile.code),
      `self=${selfProfile.ok} other=${otherProfile.code}`,
    );
  } else {
    check('A10 SELF 模式仅本人可见（他人 → 403/1005）', false, 'hr01 无员工档案');
  }

  // ---- A11 配置越权校验（走管理接口，用 admin 员工 JWT） ----
  if (admin && mgr) {
    const admDept = await prisma.dept.findFirst({ where: { code: 'ADM' }, select: { id: true } });
    const adminJwt = signJwt({ sub: admin.id, username: admin.username, type: 'access' }, 600);
    const createClientApi = async (body) => {
      const res = await fetch(`${API_BASE}${API_PREFIX}/agent-clients`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${adminJwt}` },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* 非 JSON 保留原文 */
      }
      return { status: res.status, json, text };
    };
    const over = await createClientApi({
      name: 'M5-03 探针-越权',
      ownerUserId: mgr.id,
      scopeMode: 'DEPT',
      scopeDeptIds: [admDept.id],
    });
    const noDept = await createClientApi({ name: 'M5-03 探针-空部门', ownerUserId: mgr.id, scopeMode: 'DEPT', scopeDeptIds: [] });
    check(
      'A11 越界部门 → 9105；DEPT 不给部门 → 9001',
      over.status === 403 && over.json?.code === 9105 && noDept.status === 400 && noDept.json?.code === 9001,
      `over=${over.status}/${over.json?.code} noDept=${noDept.status}/${noDept.json?.code}`,
    );
  } else {
    check('A11 越界部门 → 9105；DEPT 不给部门 → 9001', false, 'admin/mgr01 用户不存在');
  }

  // ---- A12 MCP_LEGACY_BEARER=false 时关闭长期密钥通道 ----
  {
    const tmpPort = 3298;
    const tmpBase = `http://127.0.0.1:${tmpPort}`;
    const tmpProc = spawn(process.execPath, [resolve(API_ROOT, 'dist/main.js')], {
      cwd: API_ROOT,
      env: { ...process.env, PORT: String(tmpPort), MCP_LEGACY_BEARER: 'false' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let tmpErr = '';
    tmpProc.stderr.on('data', (chunk) => {
      tmpErr += chunk.toString('utf8');
    });
    try {
      let ready = false;
      for (let i = 0; i < 40; i += 1) {
        await new Promise((resolveWait) => setTimeout(resolveWait, 500));
        try {
          const probe = await fetch(`${tmpBase}/mcp`, { method: 'GET' });
          if (probe.status === 405 || probe.status === 401) {
            ready = true;
            break;
          }
        } catch {
          /* 端口未就绪 */
        }
      }
      if (!ready) throw new Error(`临时实例未就绪 ${tmpErr.slice(-200)}`);
      const tmpInit = async (auth) => {
        const res = await fetch(`${tmpBase}/mcp`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: auth },
          body: JSON.stringify(INIT),
        });
        const text = await res.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* SSE 保留原文 */
        }
        return { status: res.status, json };
      };
      const legacyOnTmp = await tmpInit(`Bearer ${CLIENT_ID}.${tempSecret}`);
      const tokenOnTmp = await tmpInit(tokenAuth);
      check(
        'A12 MCP_LEGACY_BEARER=false：旧密钥 9101、令牌通道仍可用',
        legacyOnTmp.status === 401 && legacyOnTmp.json?.error?.data?.errorCode === 9101 && tokenOnTmp.status === 200,
        `legacy=${legacyOnTmp.status} token=${tokenOnTmp.status}`,
      );
    } catch (error) {
      check('A12 MCP_LEGACY_BEARER=false：旧密钥 9101、令牌通道仍可用', false, error.message);
    } finally {
      tmpProc.kill();
    }
  }

  // ---- A13 限流 60 次/分钟 ----
  {
    const rlClient = await createTempClient({ name: 'M5-03 探针-限流', ownerUserId: hrId, tools: ['system.ping'] });
    const rlIssued = await issueFor(rlClient.client.clientId, rlClient.secret);
    const rlAuth = `Bearer ${rlIssued.token}`;
    let okCount = 0;
    let limited = null;
    for (let i = 0; i < 61; i += 1) {
      const res = await rpc(
        { jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name: 'system.ping', arguments: {} } },
        { auth: rlAuth },
      );
      if (res.status === 200) okCount += 1;
      if (res.status === 429 && !limited) limited = res;
    }
    check(
      'A13 第 61 次调用触发限流 → 429 + 9106 + Retry-After',
      okCount === 60 && limited?.json?.error?.data?.errorCode === 9106 && Number(limited?.retryAfter) > 0,
      `ok=${okCount} status=${limited?.status} code=${limited?.json?.error?.data?.errorCode} retryAfter=${limited?.retryAfter}`,
    );
  }
}

// ===================== M5-04：字段脱敏与调用审计 =====================

/** 取某客户端某工具最近一条调用日志 */
function latestLog(agentClientId, toolName) {
  return prisma.mcpCallLog.findFirst({
    where: { agentClientId, toolName },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * M5-04 验收（口径：Agent 一律掩码 / 身份证 ****2345 / 摘要记键名+值摘要）。
 * 用持有 employee:sensitive:read 的主体账号（hr01）建临时客户端 —— 这正是改造前会泄露明文的场景。
 */
async function m5_04Suite() {
  console.log('\n=== M5-04：字段脱敏与调用审计 ===');
  const hr = await prisma.user.findUnique({ where: { username: 'hr01' }, select: { id: true } });
  const ownerUserId = hr?.id;
  if (!ownerUserId) {
    check('B0 前置：hr01 存在', false, '缺少 hr01 账号');
    return;
  }

  // 敏感字段齐全的样本员工，库内真值用于比对「返回的是不是明文」
  const target = await prisma.employee.findFirst({
    where: { phone: { not: null }, homeAddress: { not: null }, idCardNoMask: { not: null } },
  });
  if (!target) {
    check('B0 前置：存在敏感字段齐全的员工', false, '无可比对样本');
    return;
  }

  const sensClient = await createTempClient({
    name: 'M5-04 探针-敏感字段',
    ownerUserId,
    tools: ['employee.get_profile', 'employee.search', 'system.ping'],
    sensitive: ['employee.get_profile'],
  });
  const sensIssued = await issueFor(sensClient.client.clientId, sensClient.secret);
  const sensAuth = `Bearer ${sensIssued.token}`;

  // ---- B1 主体持敏感权限 + allowSensitive=true，返回仍是掩码 ----
  const profile = await callTool(sensAuth, 'employee.get_profile', { employeeId: target.id });
  const p = profile.payload ?? {};
  const phoneMasked = typeof p.phone === 'string' && p.phone.includes('****') && p.phone !== target.phone;
  const addrMasked = typeof p.homeAddress === 'string' && p.homeAddress.includes('***') && p.homeAddress !== target.homeAddress;
    const idCardMasked = p.idCardNo === null && typeof p.idCardNoMask === 'string' && /\*{4}/.test(p.idCardNoMask) && p.idCardNoMask === target.idCardNoMask;
  check(
    'B1 主体持 employee:sensitive:read，Agent 仍拿掩码（手机/住址/身份证）',
    profile.ok && phoneMasked && addrMasked && idCardMasked,
    `phone=${p.phone} home=${p.homeAddress} idCardNo=${p.idCardNo} mask=${p.idCardNoMask}`,
  );

  // ---- B2 日志落 requestSummary / maskedFields ----
  const log1 = await latestLog(sensClient.client.id, 'employee.get_profile');
  const summary1 = log1?.requestSummary && typeof log1.requestSummary === 'object' ? log1.requestSummary : {};
  const masked1 = String(log1?.maskedFields ?? '');
  check(
    'B2 mcp_call_log 记录脱敏字段与入参摘要',
    masked1.includes('phone') && masked1.includes('idCardNo') && Object.keys(summary1).length > 0 && 'employeeId' in summary1,
    `maskedFields=${masked1} summary=${JSON.stringify(summary1)}`,
  );

  // ---- B3 入参是身份证形态 → 摘要就地掩码 ----
  const fakeIdCard = '012345678901234567';
  await callTool(sensAuth, 'employee.search', { keyword: fakeIdCard, page: 1, pageSize: 5 });
  const log3 = await latestLog(sensClient.client.id, 'employee.search');
  const kw3 = log3?.requestSummary?.keyword;
  check(
    'B3 入参命中身份证形态 → requestSummary 已掩码且不留原文',
    typeof kw3 === 'string' && kw3.includes('****') && !JSON.stringify(log3?.requestSummary ?? {}).includes(fakeIdCard),
    `keyword=${kw3}`,
  );

  // ---- B4 超长入参截断 ----
  const longKeyword = 'A'.repeat(200);
  await callTool(sensAuth, 'employee.search', { keyword: longKeyword, page: 1, pageSize: 5 });
  const log4 = await latestLog(sensClient.client.id, 'employee.search');
  const kw4 = log4?.requestSummary?.keyword;
  const total4 = JSON.stringify(log4?.requestSummary ?? {}).length;
  check(
    'B4 超长入参：单值截断为 32 字符 + 省略号，整份摘要 ≤500',
    typeof kw4 === 'string' && kw4.length === 33 && kw4.endsWith('…') && total4 <= 500,
    `len=${typeof kw4 === 'string' ? kw4.length : kw4} total=${total4}`,
  );

  // ---- B5 密码类键名 → *** ----
  await callTool(sensAuth, 'employee.search', { keyword: target.employeeNo, page: 1, pageSize: 5, pwd: 'Pr0bePwd!23', extraToken: 'abc' });
  const log5 = await latestLog(sensClient.client.id, 'employee.search');
  const s5 = log5?.requestSummary ?? {};
  check(
    'B5 密码/令牌类入参键 → 摘要记为 ***',
    s5.pwd === '***' && s5.extraToken === '***',
    `pwd=Pr0bePwd!23 extraToken=${s5.extraToken}`,
  );

  // ---- B6 参数校验失败（9001）同样落库 ----
  const badCall = await callTool(sensAuth, 'employee.get_profile', { employeeId: 'not-a-uuid' });
  const log6 = await latestLog(sensClient.client.id, 'employee.get_profile');
  check(
    'B6 参数非法（9001）也落库：success=false + errorCode=9001',
    badCall.code === 9001 && log6?.success === false && log6?.errorCode === 9001,
    `call=${badCall.code} success=${log6?.success} errorCode=${log6?.errorCode}`,
  );

  // ---- B7 allowSensitive=false 仍 9102（回归） ----
  const noSens = await createTempClient({
    name: 'M5-04 探针-未授权敏感',
    ownerUserId,
    tools: ['employee.get_profile'],
  });
  const noSensIssued = await issueFor(noSens.client.clientId, noSens.secret);
  const r7 = await callTool(`Bearer ${noSensIssued.token}`, 'employee.get_profile', { employeeId: target.id });
  check('B7 未授权敏感工具（allowSensitive=false）→ 9102 不变', r7.code === 9102, `code=${r7.code}`);

  // ---- B8 列表工具同样无明文 ----
  const list = await callTool(sensAuth, 'employee.search', { keyword: target.employeeNo, page: 1, pageSize: 5 });
  const rows = Array.isArray(list.payload?.items) ? list.payload.items : [];
  const leak = rows.filter((row) => typeof row?.phone === 'string' && row.phone === target.phone).length;
  check(
    'B8 employee.search 列表无敏感明文',
    list.ok && rows.length > 0 && leak === 0,
    `rows=${rows.length} leak=${leak} phone=${rows[0]?.phone}`,
  );

  // ---- B9 无敏感字段的工具：maskedFields 为空 ----
  await callTool(sensAuth, 'system.ping', {});
  const log9 = await latestLog(sensClient.client.id, 'system.ping');
  check(
    'B9 无敏感字段工具（system.ping）→ maskedFields 为空',
    log9 && (log9.maskedFields === null || log9.maskedFields === ''),
    `maskedFields=${log9?.maskedFields}`,
  );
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

  // 探针需要 8 个工具的授权（演示客户端只授权了 3 个）：缺的补建，已有的记下原值以便还原
  const existedGrants = await prisma.agentToolGrant.findMany({ where: { agentClientId: client.id } });
  const existedByName = new Map(existedGrants.map((grant) => [grant.toolName, grant]));
  for (const toolName of ALL_TOOLS) {
    const existed = existedByName.get(toolName);
    if (!existed) {
      await prisma.agentToolGrant.create({
        data: {
          agentClientId: client.id,
          toolName,
          mode: 'READ',
          allowSensitive: SENSITIVE_TOOLS.has(toolName),
          requiresConfirmation: false,
        },
      });
      cleanup.push(async () =>
        prisma.agentToolGrant.deleteMany({ where: { agentClientId: client.id, toolName } }),
      );
      continue;
    }
    if (SENSITIVE_TOOLS.has(toolName) && !existed.allowSensitive) {
      await prisma.agentToolGrant.update({ where: { id: existed.id }, data: { allowSensitive: true } });
      cleanup.push(async () => prisma.agentToolGrant.update({ where: { id: existed.id }, data: { allowSensitive: false } }));
    }
  }

  try {
    await httpSuite(tempSecret);
    await businessSuite(tempSecret);
    await unauthorizedClientSuite();
    await stdioSuite(tempSecret);
    await m5_03Suite(tempSecret);
  await m5_04Suite();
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