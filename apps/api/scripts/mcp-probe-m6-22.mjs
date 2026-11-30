/**
 * M6-22 MCP 工具链 P2 改造验收探针
 *
 * 用法：cd apps/api && node scripts/mcp-probe-m6-22.mjs --base http://127.0.0.1:3200
 *
 * 覆盖（对应 task.md M6-22 范围 ⑪⑫⑬，口径见 docs/M6-22MCP工具链P2改造设计方案.md）：
 *   A ⑫ 枚举清单   —— meta.enum 一次返回 7 个域（6 个静态域 + gradeLevel 运行时读库），
 *                     code 与 Prisma enum 逐字一致、三语标签齐全、failReason 11 种，
 *                     非法 type 走 9001，Accept-Language 切换 hint 语言。
 *   B ⑪ 0 命中上下文 —— employee.search / talk.list / appraisal.list / election.list /
 *                     election.candidates / exam.result_summary 六个工具 0 命中时都带
 *                     dataScope{visibleEmployees, visibleWorkshops} + hint（指向 meta.enum）；
 *                     visibleEmployees 与库内「试用 + 在职」人数复算一致；
 *                     有数据的查询不出现 hint（不给正常结果加噪声）。
 *   C ⑬ traceId     —— 成功响应与错误响应（9001）顶层都带 traceId，
 *                     且该 traceId 能在 mcp_call_log 反查到同工具的那条日志。
 *
 * 探针自清理：临时替换 agt_demo_hr 的密钥哈希、临时补齐所需工具授权，结束时恢复/删除。
 */
import { PrismaClient, EmploymentStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_ARG_INDEX = process.argv.indexOf('--base');
const API_BASE =
  process.env.API_BASE ??
  (BASE_ARG_INDEX > -1 && process.argv[BASE_ARG_INDEX + 1] ? process.argv[BASE_ARG_INDEX + 1] : 'http://127.0.0.1:3200');
const MCP_URL = `${API_BASE}/mcp`;
const CLIENT_ID = 'agt_demo_hr';
const NEEDED_TOOLS = [
  'employee.search',
  'talk.list',
  'appraisal.list',
  'election.list',
  'election.candidates',
  'exam.result_summary',
  'meta.enum',
];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const here = dirname(fileURLToPath(import.meta.url));
const API_ROOT = resolve(here, '..');
const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const failures = [];
function check(label, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`  PASS  ${label}${detail ? `  (${detail})` : ''}`);
  } else {
    fail += 1;
    failures.push(label);
    console.log(`  FAIL  ${label}${detail ? `  (${detail})` : ''}`);
  }
}

// ---------- MCP 传输 ----------
let rpcId = 0;
async function rpc(body, auth, extraHeaders = {}) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...extraHeaders,
  };
  if (auth) headers.authorization = auth;
  const res = await fetch(MCP_URL, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

async function tokenFor(clientId, secret) {
  const res = await fetch(`${API_BASE}/mcp/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret }).toString(),
  });
  const json = await res.json().catch(() => null);
  if (res.status !== 200 || !json?.access_token) {
    throw new Error(`换令牌失败 ${clientId}: status=${res.status} body=${JSON.stringify(json)}`);
  }
  return `Bearer ${json.access_token}`;
}

/** 调工具：同时保留 content[0].text 解析后的 payload 与 structuredContent */
async function callTool(auth, name, args = {}, extraHeaders = {}) {
  const res = await rpc(
    { jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } },
    auth,
    extraHeaders,
  );
  const result = res.json?.result;
  const text = result?.content?.[0]?.text;
  let payload = null;
  try {
    payload = JSON.parse(text ?? '{}');
  } catch {
    payload = { raw: text };
  }
  const ok = res.status === 200 && result?.isError !== true;
  return { ok, status: res.status, payload, structured: result?.structuredContent ?? null };
}

// ---------- A 组：meta.enum ----------
async function enumSuite(auth) {
  console.log('\n=== A ⑫ 枚举清单（meta.enum） ===');
  const all = await callTool(auth, 'meta.enum', { type: 'all' });
  check('A1 type=all 调用成功', all.ok, `ok=${all.ok}`);
  const payload = all.payload ?? {};
  const types = Array.isArray(payload.availableTypes) ? payload.availableTypes : [];
  const enums = payload.enums && typeof payload.enums === 'object' ? payload.enums : {};
  check('A1 availableTypes 覆盖 7 个域', types.length === 7, `types=${types.join(',')}`);
  check(
    'A1 enums 一次返回 7 个域',
    ['employmentStatus', 'employeeType', 'appraisalStatus', 'electionStatus', 'examTaskStatus', 'failReason', 'gradeLevel'].every(
      (code) => enums[code],
    ),
    `keys=${Object.keys(enums).join(',')}`,
  );

  let itemsOk = true;
  let itemCount = 0;
  for (const [code, domain] of Object.entries(enums)) {
    if (!Array.isArray(domain.items) || domain.items.length === 0) {
      itemsOk = false;
      console.log(`        ${code} 无 items`);
      continue;
    }
    for (const item of domain.items) {
      itemCount += 1;
      if (![item.code, item.zh, item.vi, item.en].every((v) => typeof v === 'string' && v.length > 0)) {
        itemsOk = false;
        console.log(`        ${code} 存在标签缺失：${JSON.stringify(item)}`);
      }
    }
  }
  check('A2 每个域都有 items 且 code/zh/vi/en 齐全', itemsOk, `共 ${itemCount} 项`);

  const statusCodes = (enums.employmentStatus?.items ?? []).map((item) => item.code).sort();
  const prismaStatus = Object.values(EmploymentStatus).sort();
  check(
    'A3 employmentStatus 与 Prisma enum 逐字一致',
    JSON.stringify(statusCodes) === JSON.stringify(prismaStatus),
    `mcp=${statusCodes.join(',')} prisma=${prismaStatus.join(',')}`,
  );

  const failReasons = (enums.failReason?.items ?? []).map((item) => item.code);
  const uniqueFail = new Set(failReasons);
  check('A4 failReason 共 11 种且不重复', failReasons.length === 11 && uniqueFail.size === 11, `n=${failReasons.length}`);

  const grade = enums.gradeLevel ?? {};
  const gradeCodes = (grade.items ?? []).map((item) => item.code);
  const gradeRows = await prisma.appraisalTemplateGrade.findMany({ select: { level: true } });
  if (gradeRows.length === 0) {
    check(
      'A5 gradeLevel 无模板数据 → 内置 A–E 兜底',
      grade.source === 'builtin-fallback' && JSON.stringify(gradeCodes.sort()) === JSON.stringify(['A', 'B', 'C', 'D', 'E']),
      `source=${grade.source} codes=${gradeCodes.join(',')}`,
    );
  } else {
    const dbLevels = new Set(gradeRows.map((row) => row.level));
    check(
      'A5 gradeLevel 读库（appraisal_template_grade）且档位都在库里',
      grade.source !== 'builtin-fallback' && gradeCodes.length > 0 && gradeCodes.every((code) => dbLevels.has(code)),
      `source=${grade.source} n=${gradeCodes.length} db=${dbLevels.size}`,
    );
  }

  const bad = await callTool(auth, 'meta.enum', { type: 'noSuchEnumDomain' });
  check('A6 非法 type → 9001', !bad.ok && bad.payload?.code === 9001, `ok=${bad.ok} code=${bad.payload?.code}`);
  check('A6 错误响应也带 traceId', typeof bad.payload?.traceId === 'string' && UUID_RE.test(bad.payload.traceId), `traceId=${bad.payload?.traceId}`);

  const vi = await callTool(auth, 'meta.enum', { type: 'employmentStatus' }, { 'accept-language': 'vi-VN' });
  const en = await callTool(auth, 'meta.enum', { type: 'employmentStatus' }, { 'accept-language': 'en-US' });
  check(
    'A7 hint 随 Accept-Language 切换（vi / en）',
    typeof vi.payload?.hint === 'string' &&
      vi.payload.hint.includes('enum') &&
      /Khi truyền/.test(vi.payload.hint) &&
      typeof en.payload?.hint === 'string' &&
      /Pass the enum code/.test(en.payload.hint),
    `vi=${vi.payload?.hint?.slice(0, 28)}… en=${en.payload?.hint?.slice(0, 28)}…`,
  );
  check(
    'A7 单域查询只返回该域',
    Object.keys(vi.payload?.enums ?? {}).length === 1 && Boolean(vi.payload?.enums?.employmentStatus),
    `keys=${Object.keys(vi.payload?.enums ?? {}).join(',')}`,
  );

  const scoped = all.payload?.dataScope;
  check(
    'A8 meta.enum 也带 dataScope（visibleEmployees / visibleWorkshops）',
    typeof scoped?.visibleEmployees === 'number' && Array.isArray(scoped?.visibleWorkshops),
    `visible=${scoped?.visibleEmployees} workshops=${(scoped?.visibleWorkshops ?? []).length}`,
  );
}
// ---------- B 组：0 命中上下文 ----------
const EMPTY_CASES = [
  ['employee.search', { keyword: 'ZZNOSUCH922' }],
  ['talk.list', { keyword: 'ZZNOSUCH922' }],
  ['appraisal.list', { keyword: 'ZZNOSUCH922' }],
  ['election.list', { keyword: 'ZZNOSUCH922' }],
  ['election.candidates', { keyword: 'ZZNOSUCH922' }],
  ['exam.result_summary', { from: '2030-01-01', to: '2030-01-31' }],
];

async function emptyResultSuite(auth) {
  console.log('\n=== B ⑪ 0 命中上下文（6 个工具） ===');
  const traces = [];
  for (const [name, args] of EMPTY_CASES) {
    const out = await callTool(auth, name, args);
    const scope = out.payload?.dataScope;
    const hint = out.payload?.hint;
    check(
      `${name} 0 命中带 dataScope + hint`,
      out.ok &&
        typeof scope?.visibleEmployees === 'number' &&
        Array.isArray(scope?.visibleWorkshops) &&
        typeof hint === 'string' &&
        hint.includes('meta.enum'),
      `ok=${out.ok} visible=${scope?.visibleEmployees} workshops=${scope?.visibleWorkshops?.length} hint=${hint ? 'yes' : 'no'}`,
    );
    if (typeof out.payload?.traceId === 'string') traces.push({ name, traceId: out.payload.traceId });
  }

  const expectedVisible = await prisma.employee.count({
    where: { deletedAt: null, employmentStatus: { in: ['PROBATION', 'ACTIVE'] } },
  });
  const first = await callTool(auth, 'employee.search', { keyword: 'ZZNOSUCH922' });
  check(
    'B7 visibleEmployees 与库内「试用 + 在职」人数一致',
    first.payload?.dataScope?.visibleEmployees === expectedVisible,
    `mcp=${first.payload?.dataScope?.visibleEmployees} db=${expectedVisible}`,
  );

  // 有数据时不应附加 hint（避免正常结果被噪声干扰）
  const sample = await prisma.employee.findFirst({
    where: { deletedAt: null, employmentStatus: 'ACTIVE' },
    select: { employeeNo: true },
  });
  if (sample) {
    const hit = await callTool(auth, 'employee.search', { keyword: sample.employeeNo });
    // employee.search 本来就有 hint（view=summary 的字段提示），这里要判的是「0 命中上下文」没被误加：
    // 判据用 dataScope 是否存在 —— 它只在 total === 0 时附加。
    const zeroHitHint = typeof hit.payload?.hint === 'string' && hit.payload.hint.includes('本次没有查到');
    check(
      'B8 有命中时不加 0 命中上下文（无 dataScope、无 0 命中 hint）',
      hit.ok && (hit.payload?.total ?? 0) > 0 && hit.payload?.dataScope === undefined && !zeroHitHint,
      `total=${hit.payload?.total} dataScope=${hit.payload?.dataScope === undefined ? 'none' : 'present'} zeroHint=${zeroHitHint}`,
    );
  } else {
    check('B8 有命中时不加 0 命中上下文（无 dataScope、无 0 命中 hint）', false, '库内无在职员工样本，无法验证');
  }
  return traces;
}

// ---------- C 组：traceId ----------
async function traceIdSuite(auth, traces) {
  console.log('\n=== C ⑬ traceId（响应可反查日志） ===');
  check('C1 6 个 0 命中响应都带 traceId', traces.length === EMPTY_CASES.length, `n=${traces.length}/${EMPTY_CASES.length}`);
  check(
    'C1 traceId 形态为 uuid',
    traces.every((item) => UUID_RE.test(item.traceId)),
    traces.map((item) => item.traceId.slice(0, 8)).join(','),
  );

  const probe = traces.find((item) => item.name === 'employee.search');
  if (probe) {
    const log = await prisma.mcpCallLog.findFirst({ where: { traceId: probe.traceId } });
    check(
      'C2 traceId 能在 mcp_call_log 反查到同工具日志',
      Boolean(log) && log.toolName === 'employee.search',
      `log=${log ? `#${log.id.slice(0, 8)} ${log.toolName}` : 'none'}`,
    );
  } else {
    check('C2 traceId 能在 mcp_call_log 反查到同工具日志', false, '未取到 employee.search 的 traceId');
  }

  // 正常（非 0 命中）响应同样带 traceId，且 structuredContent 与 content 文本一致
  const normal = await callTool(auth, 'meta.enum', { type: 'employmentStatus' });
  check(
    'C3 正常响应 traceId 平铺在 payload 顶层',
    typeof normal.payload?.traceId === 'string' && normal.structured?.traceId === normal.payload.traceId,
    `text=${normal.payload?.traceId?.slice(0, 8)} structured=${normal.structured?.traceId?.slice(0, 8)}`,
  );
}

async function main() {
  console.log(`M6-22 P2 验收探针 → ${API_BASE}`);

  const client = await prisma.agentClient.findUnique({ where: { clientId: CLIENT_ID } });
  if (!client) {
    console.log(`演示客户端 ${CLIENT_ID} 不存在，请先执行 pnpm --filter @em/api prisma:seed`);
    process.exit(1);
  }
  const cleanup = [];
  const originalHash = client.clientSecretHash;
  const tempSecret = 'm622-' + Math.random().toString(36).slice(2) + 'Aa1';
  await prisma.agentClient.update({ where: { id: client.id }, data: { clientSecretHash: await bcrypt.hash(tempSecret, 10) } });
  cleanup.push(async () => prisma.agentClient.update({ where: { id: client.id }, data: { clientSecretHash: originalHash } }));

  const existed = await prisma.agentToolGrant.findMany({ where: { agentClientId: client.id } });
  const existedNames = new Set(existed.map((grant) => grant.toolName));
  for (const toolName of NEEDED_TOOLS) {
    if (existedNames.has(toolName)) continue;
    const created = await prisma.agentToolGrant.create({
      data: { agentClientId: client.id, toolName, allowSensitive: true },
    });
    cleanup.push(async () => prisma.agentToolGrant.delete({ where: { id: created.id } }));
  }

  try {
    const auth = await tokenFor(CLIENT_ID, tempSecret);
    await enumSuite(auth);
    const traces = await emptyResultSuite(auth);
    await traceIdSuite(auth, traces);
  } finally {
    for (const undo of cleanup.reverse()) {
      await undo().catch((error) => console.log(`  清理失败（不影响结论）：${error.message}`));
    }
    await prisma.$disconnect();
  }

  console.log(`\n=== 结果：PASS ${pass} / FAIL ${fail} ===`);
  if (fail > 0) {
    console.log(`失败项：${failures.join(' | ')}`);
    process.exit(1);
  }
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});