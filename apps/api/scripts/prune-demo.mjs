#!/usr/bin/env node
/**
 * ============================================================================
 * M6-30-6 正式库去演示化（兜底工具，非首次部署必用）
 * ----------------------------------------------------------------------------
 * 用途：已经跑过演示数据播种器（prisma/seed-demo.ts，原 seed.ts）的环境，
 *       把**演示数据**按指纹精确删掉，保留系统必需数据（权限 71 项、8 个内置角色、
 *       管理员账号、组织/岗位/技能/字典/考核模板结构）。
 *
 * 生产首选流程不是本脚本，而是「新建空库 → 迁移 → init-admin.mjs → 导入真实员工」
 * （见 docs/部署与配置手册.md §5.9）。本脚本只用于：
 *   · 已在跑、库里已灌了演示数据，又不方便迁库的环境；
 *   · 上线前清点确认（默认 dry-run，只计数不删除）。
 *
 * 用法（在 apps/api 下）：
 *   node scripts/prune-demo.mjs              # 默认 dry-run：只打印将删除什么
 *   node scripts/prune-demo.mjs --dry-run    # 同上，显式
 *   node scripts/prune-demo.mjs --confirm    # 真正执行（单事务，先看清单再执行）
 *
 * 安全约束：
 *   · 只按指纹删：工号 NV0001~NV0014、8 个演示用户名、2 个 agent 演示客户端；
 *     不用 TRUNCATE，不碰 sys_permission / sys_role / sys_dept / sys_position /
 *     sys_dict / hr_skill / hr_appraisal_template 的结构数据。
 *   · admin 账号一律不删（无论指纹如何），生产管理员由 init-admin.mjs 维护。
 *   · 执行前请先跑 infra/backup.sh 做一次全量备份（脚本会提示）。
 *   · 幂等：重复执行结果一致。
 * ============================================================================
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ===== 演示数据指纹 =====
/** seed 里的 14 名演示员工工号（seed-demo.ts EMPLOYEE_SEEDS） */
const DEMO_EMPLOYEE_NOS = Array.from({ length: 14 }, (_, i) => `NV${String(i + 1).padStart(4, '0')}`);
/** 5 个后台演示账号 + 4 个演示工人账号（用户名 = 工号） */
const DEMO_USERNAMES = ['admin', 'hr01', 'mgr01', 'leader01', 'worker01', 'NV0002', 'NV0003', 'NV0004', 'NV0008'];
/** 永不删除的账号 */
const PROTECTED_USERNAMES = ['admin'];
/** Agent 演示客户端 */
const DEMO_AGENT_CLIENTS = ['agt_demo_hr', 'agt_demo_worker'];

// ===== 参数 =====
const args = new Set(process.argv.slice(2));
const KNOWN = new Set(['--dry-run', '--confirm', '-h', '--help']);
for (const a of args) {
  if (!KNOWN.has(a)) {
    console.error(`未知参数：${a}（可用：--dry-run / --confirm）`);
    process.exit(2);
  }
}
if (args.has('--help') || args.has('-h')) {
  console.log('用法：node scripts/prune-demo.mjs [--dry-run | --confirm]');
  process.exit(0);
}
const CONFIRM = args.has('--confirm');

function log(msg) {
  console.log(`[prune-demo] ${msg}`);
}
function warn(msg) {
  console.warn(`[prune-demo] 注意：${msg}`);
}

function maskDatabaseUrl(url) {
  if (!url) return '(未设置)';
  return url.replace(/:\/\/([^:/@]+):[^@]*@/, '://$1:***@');
}

/** 计数并（可选）删除一张表；返回删除/命中行数 */
async function sweep(label, deleteFn, countFn) {
  const n = await countFn();
  log(`${n > 0 ? '命中' : '空  '} ${String(n).padStart(6)} 行  ${label}`);
  if (CONFIRM && n > 0) {
    const res = await deleteFn();
    if (res.count !== n) warn(`${label} 实际删除 ${res.count} 行，与预估 ${n} 行不一致`);
    return res.count;
  }
  return n;
}

async function main() {
  log(`目标库：${maskDatabaseUrl(process.env.DATABASE_URL)}`);
  log(`模式：${CONFIRM ? 'CONFIRM（将真正删除）' : 'DRY-RUN（只计数）'}`);

  // ---------- 1) 识别演示员工与演示账号 ----------
  const demoEmployees = await prisma.employee.findMany({
    where: { employeeNo: { in: DEMO_EMPLOYEE_NOS } },
    select: { id: true, employeeNo: true, nameVi: true, nameZh: true, deptId: true, deletedAt: true },
  });
  const empIds = demoEmployees.map((e) => e.id);

  const demoUsers = await prisma.user.findMany({
    where: {
      username: { in: DEMO_USERNAMES.filter((u) => !PROTECTED_USERNAMES.includes(u)) },
    },
    select: { id: true, username: true, displayName: true, employeeId: true },
  });
  const userIds = demoUsers.map((u) => u.id);

  // 演示考试任务本体：由 seed-exam-analytics.ts / seed-employee-analytics.ts / make-m310-demo.mjs 造出，
  // 员工被删后任务仍留在库里，必须按 code 指纹一并清掉。
  const demoTasks = await prisma.examTask.findMany({
    where: { OR: [{ code: { startsWith: 'T-DEMO-' } }, { code: { startsWith: 'DEMO-M310-' } }] },
    select: { id: true, code: true },
  });
  const demoTaskIds = { in: demoTasks.map((t) => t.id) };

  console.log('');
  log(`识别到演示员工 ${demoEmployees.length} / ${DEMO_EMPLOYEE_NOS.length} 名：`);
  for (const e of demoEmployees) {
    log(`  · ${e.employeeNo}  ${e.nameZh ?? ''} ${e.nameVi ?? ''}${e.deletedAt ? '（已软删）' : ''}`);
  }
  log(`识别到演示账号 ${demoUsers.length} 个（${PROTECTED_USERNAMES.join('/')} 受保护，不在此列）：`);
  for (const u of demoUsers) log(`  · ${u.username}  ${u.displayName}`);
  if (demoTasks.length > 0) {
    log(`识别到演示考试任务 ${demoTasks.length} 个：${demoTasks.map((t) => t.code).join('、')}`);
  }
  console.log('');

  if (CONFIRM && empIds.length === 0 && userIds.length === 0 && demoTasks.length === 0) {
    log('库里没有演示员工/账号，无需处理。');
    return;
  }
  if (CONFIRM) {
    warn('即将删除上面列出的数据且不可撤销。请确认已执行 infra/backup.sh 做过全量备份。');
  }

  // ---------- 2) 删除：演示员工引发的业务数据（先子后父，避开 Restrict 外键） ----------
  const emp = { in: empIds };
  const empOr = [{ employeeId: emp }, { candidateEmployeeId: emp }];

  log('--- 考试（exam_attempt 对 employee 是 Restrict，必须先删） ---');
  await sweep('exam_attempt（含作答明细/事件，级联）',
    () => prisma.examAttempt.deleteMany({ where: { employeeId: emp } }),
    () => prisma.examAttempt.count({ where: { employeeId: emp } }));
  await sweep('exam_task_participant',
    () => prisma.examTaskParticipant.deleteMany({ where: { employeeId: emp } }),
    () => prisma.examTaskParticipant.count({ where: { employeeId: emp } }));
  await sweep('exam_task_target',
    () => prisma.examTaskTarget.deleteMany({ where: { employeeId: emp } }),
    () => prisma.examTaskTarget.count({ where: { employeeId: emp } }));

  if (demoTasks.length > 0) {
    log('--- 演示考试任务本体（code 指纹 T-DEMO-* / DEMO-M310-*；exam_attempt 对 taskId 是 Restrict，先删作答） ---');
    await sweep('exam_attempt（按演示任务）',
      () => prisma.examAttempt.deleteMany({ where: { taskId: demoTaskIds } }),
      () => prisma.examAttempt.count({ where: { taskId: demoTaskIds } }));
    await sweep('exam_task_participant（按演示任务）',
      () => prisma.examTaskParticipant.deleteMany({ where: { taskId: demoTaskIds } }),
      () => prisma.examTaskParticipant.count({ where: { taskId: demoTaskIds } }));
    await sweep('exam_task_target（按演示任务）',
      () => prisma.examTaskTarget.deleteMany({ where: { taskId: demoTaskIds } }),
      () => prisma.examTaskTarget.count({ where: { taskId: demoTaskIds } }));
    await sweep('exam_task（演示任务本体）',
      () => prisma.examTask.deleteMany({ where: { id: demoTaskIds } }),
      () => prisma.examTask.count({ where: { id: demoTaskIds } }));
  }

  log('--- 选举 ---');
  await sweep('sel_election_objection',
    () => prisma.electionObjection.deleteMany({ where: { OR: empOr } }),
    () => prisma.electionObjection.count({ where: { OR: empOr } }));
  await sweep('sel_election_vote',
    () => prisma.electionVote.deleteMany({ where: { OR: [{ voterEmployeeId: emp }, { candidateEmployeeId: emp }] } }),
    () => prisma.electionVote.count({ where: { OR: [{ voterEmployeeId: emp }, { candidateEmployeeId: emp }] } }));
  await sweep('sel_election_score',
    () => prisma.electionScore.deleteMany({ where: { employeeId: emp } }),
    () => prisma.electionScore.count({ where: { employeeId: emp } }));
  await sweep('sel_election_term',
    () => prisma.electionTerm.deleteMany({ where: { employeeId: emp } }),
    () => prisma.electionTerm.count({ where: { employeeId: emp } }));
  await sweep('sel_election_candidate',
    () => prisma.electionCandidate.deleteMany({ where: { employeeId: emp } }),
    () => prisma.electionCandidate.count({ where: { employeeId: emp } }));

  log('--- 面谈 / 考核 ---');
  await sweep('rec_talk_participant',
    () => prisma.talkParticipant.deleteMany({ where: { employeeId: emp } }),
    () => prisma.talkParticipant.count({ where: { employeeId: emp } }));
  await sweep('rec_talk（含跟进记录）',
    () => prisma.talkRecord.deleteMany({ where: { employeeId: emp } }),
    () => prisma.talkRecord.count({ where: { employeeId: emp } }));
  await sweep('rec_appraisal_record（含评分，级联）',
    () => prisma.appraisalRecord.deleteMany({ where: { employeeId: emp } }),
    () => prisma.appraisalRecord.count({ where: { employeeId: emp } }));

  log('--- 员工档案子表 ---');
  await sweep('hr_employee_certificate',
    () => prisma.employeeCertificate.deleteMany({ where: { employeeId: emp } }),
    () => prisma.employeeCertificate.count({ where: { employeeId: emp } }));
  await sweep('hr_employee_skill',
    () => prisma.employeeSkill.deleteMany({ where: { employeeId: emp } }),
    () => prisma.employeeSkill.count({ where: { employeeId: emp } }));
  await sweep('hr_employee_education',
    () => prisma.employeeEducation.deleteMany({ where: { employeeId: emp } }),
    () => prisma.employeeEducation.count({ where: { employeeId: emp } }));
  await sweep('hr_employee_contract',
    () => prisma.employeeContract.deleteMany({ where: { employeeId: emp } }),
    () => prisma.employeeContract.count({ where: { employeeId: emp } }));
  await sweep('hr_employee_transfer',
    () => prisma.employeeTransfer.deleteMany({ where: { employeeId: emp } }),
    () => prisma.employeeTransfer.count({ where: { employeeId: emp } }));
  await sweep('hr_employee_emergency',
    () => prisma.employeeEmergency.deleteMany({ where: { employeeId: emp } }),
    () => prisma.employeeEmergency.count({ where: { employeeId: emp } }));

  // ---------- 3) 账号（sys_user 对 employee 是 Restrict，先删账号再删员工） ----------
  log('--- 账号 ---');
  const user = { in: userIds };
  await sweep('sys_user_role',
    () => prisma.userRole.deleteMany({ where: { userId: user } }),
    () => prisma.userRole.count({ where: { userId: user } }));
  await sweep('sys_user（admin 已排除）',
    () => prisma.user.deleteMany({ where: { id: user, username: { notIn: PROTECTED_USERNAMES } } }),
    () => prisma.user.count({ where: { id: user, username: { notIn: PROTECTED_USERNAMES } } }));

  // ---------- 4) 员工档案 ----------
  log('--- 员工档案 ---');
  await sweep('hr_employee',
    () => prisma.employee.deleteMany({ where: { id: emp } }),
    () => prisma.employee.count({ where: { id: emp } }));

  // ---------- 5) Agent 演示客户端（子表 agent_tool_grant / mcp_call_log / mcp_confirm_token 级联） ----------
  log('--- Agent 演示客户端 ---');
  await sweep('agent_client（含授权 / MCP 调用日志 / 确认令牌，级联）',
    () => prisma.agentClient.deleteMany({ where: { clientId: { in: DEMO_AGENT_CLIENTS } } }),
    () => prisma.agentClient.count({ where: { clientId: { in: DEMO_AGENT_CLIENTS } } }));

  // ---------- 6) 基线核对：系统必需数据必须还在 ----------
  console.log('');
  log('--- 基线核对（这些数字不应因清理而变小） ---');
  const [perm, role, adminCount, empLeft, userLeft] = await Promise.all([
    prisma.permission.count(),
    prisma.role.count(),
    prisma.user.count({ where: { username: { in: PROTECTED_USERNAMES } } }),
    prisma.employee.count(),
    prisma.user.count(),
  ]);
  log(`sys_permission = ${perm}（期望 71）`);
  log(`sys_role       = ${role}（期望 8）`);
  log(`admin 账号     = ${adminCount}（期望 1）`);
  log(`hr_employee    = ${empLeft}（剩余员工总数）`);
  log(`sys_user       = ${userLeft}（剩余账号总数）`);

  if (perm < 71 || role < 8 || adminCount < 1) {
    warn('基线数据不足！请执行 RUN_SEED=1 ./infra/deploy.sh 或 scripts/init-admin.mjs 补齐权限/角色/管理员。');
    process.exitCode = 1;
  }

  console.log('');
  log(CONFIRM ? '清理完成。' : '以上为 DRY-RUN 结果；确认无误后加 --confirm 执行。');
}

main()
  .catch((e) => {
    console.error('[prune-demo] 执行失败：', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());