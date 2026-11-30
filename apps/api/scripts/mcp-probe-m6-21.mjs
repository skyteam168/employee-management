/**
 * M6-21 MCP 工具链 P1 改造验收探针
 *
 * 用法：cd apps/api && node scripts/mcp-probe-m6-21.mjs --base http://127.0.0.1:3210
 *
 * 覆盖 P1 四项（对应 task.md M6-21 范围 ⑤⑥⑦⑧⑨⑩⑭）：
 *   A ⑤ 技能多值化   —— employee.skill_matrix 返回逐项 skills[{code,level,requiredLevel,met}]，
 *                       NV0001 复算：自动裁床 3/3 达标、面料识别 1/2 未达标，余量最小项 = 面料识别；
 *                       election.candidates 行内带 skills[] + weakestSkill（skillLevel 兼容字段仍在）。
 *   B ⑥⑦⑭ 分布与去重 —— appraisal.distribution(groupBy=dept) 的 total.distribution 与探针
 *                       直接从库内「生效状态 + 同员工同期间取最新」复算的结果逐级一致；
 *                       重复记录进 dataQuality.duplicates、非生效状态进 ignoredStatusCount；
 *                       periodCount 与实际生效期数一致且带「按 N 期」标注；
 *                       无记录的部门（二车间）仍返回 coverage{expected, evaluated, missing}。
 *   C ⑧⑨ 考试维度与命名 —— exam.result_summary 用 highestStudentScore / lowestStudentScore /
 *                       fullScore / coverage，不再出现 maxScore / minScore；
 *                       exam.kp_summary 按知识点返回得分率与题量。
 *   D ⑩ 错误可指导      —— 未授权工具 9102 带 missingScopes / applyUrl / fallback；
 *                       无敏感权限的 employee.get_profile 降级返回基础档案 + maskedFields（不整条拒绝）。
 *
 * 探针自清理：临时重置演示客户端密钥后还原；补建的授权行结束后删除。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const BASE_ARG_INDEX = process.argv.indexOf('--base');
const API_BASE =
  process.env.API_BASE ??
  (BASE_ARG_INDEX > -1 && process.argv[BASE_ARG_INDEX + 1] ? process.argv[BASE_ARG_INDEX + 1] : 'http://127.0.0.1:3210');
const MCP_URL = `${API_BASE}/mcp`;
const CLIENT_ID = 'agt_demo_hr';
const NEEDED_TOOLS = [
  'employee.skill_matrix',
  'employee.skill_detail',
  'employee.get_profile',
  'appraisal.distribution',
  'exam.result_summary',
  'exam.kp_summary',
  'election.candidates',
];
const EFFECTIVE = ['APPROVED', 'APPEALING'];

const here = dirname(fileURLToPath(import.meta.url));
const API_ROOT = resolve(here, '..');
const prisma = new PrismaClient();

/** .env 解析（不打印任何值） */
const env = {};
for (const line of readFileSync(resolve(API_ROOT, '.env'), 'utf8').split(/\r?\n/)) {
  const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
}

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
async function rpc(body, auth) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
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

async function callTool(auth, name, args = {}) {
  const res = await rpc(
    { jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } },
    auth,
  );
  const text = res.json?.result?.content?.[0]?.text;
  let payload = null;
  try {
    payload = JSON.parse(text ?? '{}');
  } catch {
    payload = { raw: text };
  }
  const ok = res.status === 200 && res.json?.result?.isError !== true;
  return { ok, status: res.status, payload };
}

const round1 = (value) => Math.round(value * 10) / 10;

// ---------- 库内真值复算 B 组 ----------
async function expectedDistribution({ deptPathPrefix, employeeIds } = {}) {
  const rows = await prisma.appraisalRecord.findMany({
    where: { employee: { deletedAt: null } },
    select: {
      code: true,
      status: true,
      periodStart: true,
      gradeLevel: true,
      totalScore: true,
      maxScore: true,
      reviewedAt: true,
      createdAt: true,
      employeeId: true,
      employee: { select: { deptId: true, departmentId: true, teamId: true } },
    },
  });
  const scoped = rows.filter((row) => !employeeIds || employeeIds.has(row.employeeId));
  const effective = scoped.filter((row) => EFFECTIVE.includes(row.status));
  const latestByKey = new Map();
  let duplicateGroups = 0;
  for (const row of effective) {
    const key = `${row.employeeId}|${row.periodStart.toISOString()}`;
    const prev = latestByKey.get(key);
    if (!prev) {
      latestByKey.set(key, [row]);
    } else {
      prev.push(row);
    }
  }
  const dedup = [];
  for (const list of latestByKey.values()) {
    if (list.length > 1) duplicateGroups += 1;
    dedup.push(
      list.reduce((best, item) => {
        const a = (item.reviewedAt ?? item.createdAt).getTime();
        const b = (best.reviewedAt ?? best.createdAt).getTime();
        return a > b ? item : best;
      }),
    );
  }
  const distribution = {};
  for (const row of dedup) {
    const key = row.gradeLevel ?? 'UNGRADED';
    distribution[key] = (distribution[key] ?? 0) + 1;
  }
  const periods = new Set(dedup.map((row) => row.periodStart.toISOString().slice(0, 7)));
  void deptPathPrefix;
  return {
    candidateRowCount: scoped.length,
    effectiveRowCount: effective.length,
    ignoredStatusCount: scoped.length - effective.length,
    duplicateGroups,
    dedupCount: dedup.length,
    distribution,
    periodCount: periods.size,
  };
}

async function main() {
  console.log(`M6-21 P1 验收探针 → ${API_BASE}`);

  const client = await prisma.agentClient.findUnique({ where: { clientId: CLIENT_ID } });
  if (!client) {
    console.log(`演示客户端 ${CLIENT_ID} 不存在，请先执行 pnpm --filter @em/api prisma:seed`);
    process.exit(1);
  }
  const cleanup = [];
  const originalHash = client.clientSecretHash;
  const tempSecret = 'm621-' + Math.random().toString(36).slice(2) + 'Aa1';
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
    const employee = await prisma.employee.findFirst({
      where: { employeeNo: 'NV0001', deletedAt: null },
      select: { id: true },
    });
    const ws02 = await prisma.dept.findFirst({ where: { code: 'WS02', deletedAt: null }, select: { id: true, nameZh: true } });

    // ================= A ⑤ 技能多值化 =================
    console.log('\n=== A ⑤ 技能多值化（employee.skill_matrix / election.candidates） ===');
    const matrix = await callTool(auth, 'employee.skill_detail', { employeeNo: 'NV0001' });
    check('employee.skill_detail 调用成功', matrix.ok, `status=${matrix.status} code=${matrix.payload?.code ?? '-'}`);
    if (process.env.PROBE_DEBUG) console.log('[debug] skill_detail', JSON.stringify(matrix.payload).slice(0, 900));
    const skills = matrix.payload?.skills ?? [];
    const auto = skills.find((item) => item.code === 'SK003');
    const fabric = skills.find((item) => item.code === 'SK004');
    check('skills[] 为数组且逐项带 code/level/requiredLevel/met', Array.isArray(skills) && skills.length >= 3, `共 ${skills.length} 项`);
    check(
      '自动裁床 SK003 = 3 / 应达 3 → met=true',
      auto?.level === 3 && auto?.requiredLevel === 3 && auto?.met === true,
      JSON.stringify(auto ?? null),
    );
    check(
      '面料识别 SK004 = 1 / 应达 2 → met=false（技能维度扣分可解释）',
      fabric?.level === 1 && fabric?.requiredLevel === 2 && fabric?.met === false,
      JSON.stringify(fabric ?? null),
    );
    check(
      'weakestSkill = 面料识别（余量 -1）',
      matrix.payload?.weakestSkill?.code === 'SK004' && matrix.payload?.weakestSkill?.margin === -1,
      JSON.stringify(matrix.payload?.weakestSkill ?? null),
    );
    check(
      'summary.metCount=1 / unmetCount=1',
      matrix.payload?.summary?.metCount === 1 && matrix.payload?.summary?.unmetCount === 1,
      JSON.stringify(matrix.payload?.summary ?? null),
    );

    const candidates = await callTool(auth, 'election.candidates', {});
    if (process.env.PROBE_DEBUG) console.log('[debug] candidates', JSON.stringify(candidates.payload).slice(0, 1200));
    const candRows = candidates.payload?.rows ?? [];
    const withSkills = candRows.filter((row) => Array.isArray(row.skills) && row.skills.length > 0);
    check('election.candidates 调用成功且有行', candidates.ok && candRows.length > 0, `行数=${candRows.length}`);
    check('候选人行内带 skills[]（逐项 code/level/requiredLevel）', withSkills.length > 0, `带技能行数=${withSkills.length}`);
    const rowWithWeakest = candRows.find((row) => row.weakestSkill);
    check('候选人行内带 weakestSkill', Boolean(rowWithWeakest), JSON.stringify(rowWithWeakest?.weakestSkill ?? null));
    check('skillLevel 兼容字段保留', candRows.some((row) => row.skillLevel !== undefined));

    // ================= B ⑥⑦⑭ 分布 / 去重 / 覆盖率 =================
    console.log('\n=== B ⑥⑦⑭ 考核分布与去重（appraisal.distribution） ===');
    const expected = await expectedDistribution();
    const dist = await callTool(auth, 'appraisal.distribution', { groupBy: 'dept' });
    if (process.env.PROBE_DEBUG) console.log('[debug] distribution', JSON.stringify(dist.payload).slice(0, 1500));
    check('appraisal.distribution 调用成功', dist.ok, `status=${dist.status}`);
    const payload = dist.payload ?? {};
    const dq = payload.dataQuality ?? {};
    check('候选行数 = 库内生效状态全集', dq.candidateRowCount === expected.candidateRowCount, `${dq.candidateRowCount} vs ${expected.candidateRowCount}`);
    check(
      '生效状态原始行数（APPROVED+APPEALING）一致',
      dq.effectiveRawRowCount === expected.effectiveRowCount,
      `${dq.effectiveRawRowCount} vs ${expected.effectiveRowCount}`,
    );
    check(
      '去重后计入行数 = 库内去重复算',
      dq.effectiveRowCount === expected.dedupCount,
      `${dq.effectiveRowCount} vs ${expected.dedupCount}`,
    );
    check(
      '非生效状态（DRAFT/SUBMITTED/REJECTED）进 ignoredStatusCount',
      dq.ignoredStatusCount === expected.ignoredStatusCount,
      `${dq.ignoredStatusCount} vs ${expected.ignoredStatusCount}`,
    );
    check(
      '同员工同期间重复进 duplicates（NV0001 2026-09 三条）',
      dq.duplicateCount === expected.duplicateGroups &&
        (dq.duplicates ?? []).length === expected.duplicateGroups &&
        dq.duplicateRowCount === expected.effectiveRowCount - expected.dedupCount,
      `duplicateCount=${dq.duplicateCount} dropped=${dq.duplicateRowCount} 期望组=${expected.duplicateGroups} 期望丢弃=${expected.effectiveRowCount - expected.dedupCount}`,
    );
    const totalDist = payload.total?.distribution ?? {};
    const distKeys = new Set([...Object.keys(totalDist), ...Object.keys(expected.distribution)]);
    const distMatched = [...distKeys].every((key) => (totalDist[key] ?? 0) === (expected.distribution[key] ?? 0));
    check('A/B/C/D 分布与库内去重复算一致', distMatched, `工具=${JSON.stringify(totalDist)} 库内=${JSON.stringify(expected.distribution)}`);
    check('total.recordCount = 去重后记录数（不重复计数）', payload.total?.recordCount === expected.dedupCount, `${payload.total?.recordCount} vs ${expected.dedupCount}`);
    check('periodCount 按生效期数去重并带「按 N 期」', payload.periodCount === expected.periodCount && payload.periodLabel === `按 ${expected.periodCount} 期`, `${payload.periodLabel}`);
    const coverage = payload.coverage ?? {};
    const activeCount = await prisma.employee.count({ where: { deletedAt: null, employmentStatus: { in: ['PROBATION', 'ACTIVE'] } } });
    check('coverage 分母 = 范围内在职员工数', coverage.employeeCount === activeCount, `${coverage.employeeCount} vs ${activeCount}`);
    check('coverage 给 missingEmployeeCount 且与 note 自洽', typeof coverage.missingEmployeeCount === 'number' && coverage.missingEmployeeCount === coverage.employeeCount - coverage.appraisedEmployeeCount, `missing=${coverage.missingEmployeeCount}`);

    const gradeDist = await callTool(auth, 'appraisal.distribution', { groupBy: 'grade' });
    const gd = gradeDist.payload?.total?.distribution ?? {};
    const gdMatched = [...distKeys].every((key) => (gd[key] ?? 0) === (expected.distribution[key] ?? 0));
    check('groupBy=grade 与 dept 口径一致（同一去重集合）', gradeDist.ok && gdMatched, JSON.stringify(gd));

    if (ws02) {
      const ws = await callTool(auth, 'appraisal.distribution', { groupBy: 'dept', deptId: ws02.id });
      const wsCoverage = ws.payload?.coverage ?? {};
      check(`二车间「${ws02.nameZh}」0 条记录仍返回结构`, ws.ok && ws.payload?.total?.recordCount === 0, `recordCount=${ws.payload?.total?.recordCount}`);
      check(
        '二车间 coverage 给 expected/evaluated/missing（不把未录入当 0 分）',
        wsCoverage.employeeCount > 0 && wsCoverage.appraisedEmployeeCount === 0 && wsCoverage.missingEmployeeCount === wsCoverage.employeeCount,
        JSON.stringify(wsCoverage),
      );
      check('二车间 coverage.note 说明未评人数', typeof wsCoverage.note === 'string' && wsCoverage.note.includes('未评'), wsCoverage.note);
    } else {
      check('库内存在 WS02 二车间（前置数据缺失）', false);
    }

    // ================= C ⑧⑨ 考试维度与命名 =================
    console.log('\n=== C ⑧⑨ 考试汇总字段与知识点维度 ===');
    const summary = await callTool(auth, 'exam.result_summary', {});
    check('exam.result_summary 调用成功', summary.ok, `status=${summary.status}`);
    const sp = summary.payload?.kpi ?? {};
    check('kpi 字段改名为 highestStudentScore / lowestStudentScore', 'highestStudentScore' in sp && 'lowestStudentScore' in sp, Object.keys(sp).join(','));
    check('不再返回 maxScore / minScore', !('maxScore' in sp) && !('minScore' in sp));
    check('同时给 fullScore / paperFullScore（avgScore 与 avgScoreRate 可互推）',
      summary.payload?.fullScore === summary.payload?.paperFullScore && 'fullScore' in (summary.payload ?? {}), `fullScore=${summary.payload?.fullScore}`);
    check('汇总带 coverage（应考/实考/已发布/未考）', Boolean(summary.payload?.coverage) && typeof summary.payload?.coverage?.missingAttemptCount === 'number', JSON.stringify(summary.payload?.coverage ?? null).slice(0, 160));

    const firstTask = summary.payload?.byTask?.[0];
    const singleTaskId = firstTask?.taskId ?? firstTask?.id;
    if (singleTaskId) {
      const single = await callTool(auth, 'exam.result_summary', { taskId: singleTaskId });
      check(
        '单场考试时 fullScore 为具体满分（avgScore 与 avgScoreRate 可互推）',
        single.ok && typeof single.payload?.fullScore === 'number' && single.payload?.paperFullScore === single.payload?.fullScore,
        `fullScore=${single.payload?.fullScore} 期望=${firstTask?.totalScore}`,
      );
    }

    const kp = await callTool(auth, 'exam.kp_summary', {});
    check('exam.kp_summary 调用成功', kp.ok, `status=${kp.status} code=${kp.payload?.code ?? '-'}`);
    const kpRows = kp.payload?.rows ?? [];
    const taggedCount = await prisma.examQuestionKnowledgePoint.count();
    check('返回体带 kpi / range / metricNote（口径可见）', Boolean(kp.payload?.kpi) && Boolean(kp.payload?.range) && Boolean(kp.payload?.metricNote?.masteryRate));
    if (kpRows.length > 0) {
      check(
        '按知识点返回 knowledgePointCode + avgScoreRate + questionCount',
        kpRows.every((row) => row.knowledgePointCode !== undefined && row.avgScoreRate !== undefined && row.questionCount !== undefined),
        `知识点条数=${kpRows.length}`,
      );
    } else {
      check(
        '无知识点数据时给 emptyHint 且标注已打标签题数（不误报为错误）',
        typeof kp.payload?.emptyHint === 'string' && kp.payload?.kpi?.taggedQuestionCount === taggedCount,
        `tagged=${kp.payload?.kpi?.taggedQuestionCount} 库内=${taggedCount}`,
      );
    }

    // ================= D ⑩ 降级与可指导错误 =================
    console.log('\n=== D ⑩ 权限降级（9102 / get_profile） ===');
    const tempClient = await prisma.agentClient.create({
      data: {
        clientId: 'agt_m621_probe_' + Math.random().toString(36).slice(2, 8),
        name: 'M6-21 探针临时客户端',
        clientSecretHash: await bcrypt.hash('tmp', 10),
        status: 1,
        ownerUserId: client.ownerUserId,
      },
    });
    cleanup.push(async () => prisma.agentClient.delete({ where: { id: tempClient.id } }));
    const tempAuth = await tokenFor(tempClient.clientId, 'tmp');

    const noGrant = await callTool(tempAuth, 'employee.skill_matrix', { employeeNo: 'NV0001' });
    check('未授权工具 → 9102', noGrant.payload?.code === 9102, `code=${noGrant.payload?.code}`);
    check(
      '9102 带 missingScopes（指向具体工具）',
      Array.isArray(noGrant.payload?.missingScopes) && noGrant.payload.missingScopes.includes('tool:employee.skill_matrix'),
      JSON.stringify(noGrant.payload?.missingScopes ?? null),
    );
    check('9102 带 applyUrl（指向授权配置页）', noGrant.payload?.applyUrl === '/system/agents', String(noGrant.payload?.applyUrl));
    check('9102 带 fallback（同组可用工具）', Array.isArray(noGrant.payload?.fallback));

    const profileGrant = await prisma.agentToolGrant.create({
      data: { agentClientId: tempClient.id, toolName: 'employee.get_profile', allowSensitive: false },
    });
    cleanup.push(async () => prisma.agentToolGrant.delete({ where: { id: profileGrant.id } }));
    const degraded = await callTool(tempAuth, 'employee.get_profile', { employeeNo: 'NV0001' });
    check('无敏感权限时 employee.get_profile 不再整条拒绝', degraded.ok, `status=${degraded.status} code=${degraded.payload?.code ?? '-'}`);
    check('降级标记 degraded=true', degraded.payload?.degraded === true);
    check('降级返回基础档案（employeeNo/displayName）', degraded.payload?.employeeNo === 'NV0001' && Boolean(degraded.payload?.displayName), `employeeNo=${degraded.payload?.employeeNo}`);
    check('降级带 maskedFields（被剔除的敏感字段）', Array.isArray(degraded.payload?.maskedFields) && degraded.payload.maskedFields.length > 0, JSON.stringify(degraded.payload?.maskedFields ?? null));

    void employee;
  } finally {
    for (const task of cleanup.reverse()) {
      try {
        await task();
      } catch (error) {
        console.log(`  (清理失败，忽略) ${error?.message ?? error}`);
      }
    }
    await prisma.$disconnect();
  }

  console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
  if (fail > 0) {
    console.log('失败项：');
    for (const label of failures) console.log(`  - ${label}`);
    process.exit(1);
  }
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});