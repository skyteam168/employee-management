// M6-30-5 验收脚本：停用 / 离职 / 登出后旧令牌立即失效
// 用法：node scripts/smoke-m6-30-5-token-revoke.mjs
// 前置：API 已在 .env 的 PORT 上运行（默认 3200），本地 dev 库已迁移到含 sys_user.tokenVersion 的版本。
// 说明：管理员令牌用 JWT_SECRET 现签（不落地口令），其余全部走真实 HTTP 接口，与界面同一套校验。
// 数据：会临时建 1~2 个 smoke 账号与 1 条员工，结束后软删除清理。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// 脚本不额外装依赖：HS256 手工签 / 解（与 @nestjs/jwt 同一算法与密钥）
function b64url(input) {
  return Buffer.from(input).toString('base64url');
}
function signHs256(payload, secret, ttlSec) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec }));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}
function decodeJwt(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1] ?? '', 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

const root = path.resolve(import.meta.dirname, '..');
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, '.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"(.*)"$/, '$1')];
    }),
);
const prefix = (env.API_PREFIX ?? '/api/v1').replace(/^\/+/, '');
const BASE = `http://127.0.0.1:${env.PORT ?? 3200}/${prefix}`;
const prisma = new PrismaClient();

const stamp = Date.now().toString(36);
const pwd = ['Smoke', '30', '5', '@', stamp].join(''); // 测试口令由片段拼出
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
}

async function call(method, url, body, token) {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* 空响应 */
  }
  return { http: res.status, code: json?.code, message: json?.message, data: json?.data };
}

// 管理员身份：用库里的 tokenVersion 现签一个 access 令牌（含 tv，和登录签发的同构）
const adminRow = await prisma.user.findFirst({
  where: { username: 'admin', deletedAt: null, status: 1 },
  select: { id: true, username: true, tokenVersion: true },
});
if (!adminRow) {
  console.error('找不到启用状态的 admin 账号，先跑 seed 再执行本脚本');
  process.exit(2);
}
const adminToken = signHs256(
  { sub: adminRow.id, username: adminRow.username, type: 'access', tv: adminRow.tokenVersion },
  env.JWT_SECRET,
  3600,
);
console.log(`base = ${BASE}；admin.tokenVersion = ${adminRow.tokenVersion}`);

const me0 = await call('GET', '/auth/me', undefined, adminToken);
check('回归：管理员令牌 /auth/me 200', me0.http === 200 && me0.code === 0, `http=${me0.http}`);

// 选一个非超管角色（优先 WORKER）给临时账号
const roles = await call('GET', '/roles', undefined, adminToken);
const roleList = roles.data?.items ?? roles.data ?? [];
const role = roleList.find((r) => r.code === 'WORKER') ?? roleList.find((r) => r.code !== 'SUPER_ADMIN');
check('回归：/roles 可读', Array.isArray(roleList) && roleList.length > 0, `roles=${roleList.length}`);
if (!role) {
  console.error('没有可用角色，终止');
  process.exit(2);
}

const createdUsers = [];
const createdEmployees = [];

async function makeTempUser(tag, extra = {}) {
  const username = `smoke_${tag}_${stamp}`;
  const res = await call(
    'POST',
    '/users',
    { username, password: pwd, displayName: `SMOKE ${tag}`, roleIds: [role.id], status: 1, ...extra },
    adminToken,
  );
  const id = res.data?.id ?? res.data?.userId;
  if (res.http !== 201 && res.http !== 200) throw new Error(`建账号失败 ${tag}: http=${res.http} ${res.message}`);
  createdUsers.push(username);
  return { id, username };
}

// ───────────────────────── 场景 A：停用 → 立即失效；重新启用 → 可再登录
const userA = await makeTempUser('a');
const loginA = await call('POST', '/auth/login', { username: userA.username, password: pwd });
check(
  'A1 临时账号登录成功并拿到 access+refresh',
  loginA.http === 201 || loginA.http === 200,
  `http=${loginA.http}`,
);
const accessA = loginA.data?.accessToken;
const refreshA = loginA.data?.refreshToken;
check('A2 登录令牌载荷带 tv', !!accessA && decodeJwt(accessA)?.tv !== undefined, `tv=${decodeJwt(accessA ?? '')?.tv}`);

const before = await call('GET', '/auth/me', undefined, accessA);
check('A3 停用前 /auth/me 200', before.http === 200 && before.code === 0, `http=${before.http}`);

const disable = await call('PATCH', `/users/${userA.id}`, { status: 0 }, adminToken);
check('A4 管理员停用成功', disable.http === 200, `http=${disable.http}`);

const afterDisable = await call('GET', '/auth/me', undefined, accessA);
check('A5 停用后旧 access 令牌下一次请求即 401', afterDisable.http === 401 && afterDisable.code === 1002, `http=${afterDisable.http} code=${afterDisable.code}`);

const bizAfterDisable = await call('GET', '/employees?page=1&pageSize=1', undefined, accessA);
check('A6 停用后旧 access 调业务接口同样 401', bizAfterDisable.http === 401, `http=${bizAfterDisable.http}`);

const refreshAfterDisable = await call('POST', '/auth/refresh', { refreshToken: refreshA });
check('A7 停用后旧 refresh 换令牌 401', refreshAfterDisable.http === 401, `http=${refreshAfterDisable.http} code=${refreshAfterDisable.code}`);

const reloginDisabled = await call('POST', '/auth/login', { username: userA.username, password: pwd });
check('A8 停用状态下不允许登录（403 账号已停用）', reloginDisabled.http === 403 && reloginDisabled.code === 1003, `http=${reloginDisabled.http} code=${reloginDisabled.code}`);

const enable = await call('PATCH', `/users/${userA.id}`, { status: 1 }, adminToken);
check('A9 重新启用成功', enable.http === 200, `http=${enable.http}`);
const relogin = await call('POST', '/auth/login', { username: userA.username, password: pwd });
check('A10 重新启用后可正常登录', (relogin.http === 200 || relogin.http === 201) && relogin.code === 0, `http=${relogin.http}`);
const staleStillDead = await call('GET', '/auth/me', undefined, accessA);
check('A11 重新启用后旧 access 令牌仍然无效（版本已递增）', staleStillDead.http === 401, `http=${staleStillDead.http}`);

const resetPwd = await call('POST', `/users/${userA.id}/reset-password`, { newPassword: ['Reset', '30', '5', '@', stamp].join('') }, adminToken);
check('A12 管理员重置口令后旧 access 令牌立即失效', resetPwd.http === 200 || resetPwd.http === 201, `http=${resetPwd.http}`);
const afterReset = await call('GET', '/auth/me', undefined, relogin.data?.accessToken);
check('A13 重置口令后旧 access 401', afterReset.http === 401, `http=${afterReset.http}`);

// ───────────────────────── 场景 B：登出 → 旧 access/refresh 立即失效
const newPwd = ['Reset', '30', '5', '@', stamp].join('');
const reloginB = await call('POST', '/auth/login', { username: userA.username, password: newPwd });
check('B0 重置口令后用新口令登录成功', reloginB.http === 200 || reloginB.http === 201, `http=${reloginB.http}`);
const accessB = reloginB.data?.accessToken;
const refreshB = reloginB.data?.refreshToken;
const logout = await call('POST', '/auth/logout', undefined, accessB);
check('B1 登出成功', logout.http === 200 || logout.http === 201, `http=${logout.http}`);
const afterLogout = await call('GET', '/auth/me', undefined, accessB);
check('B2 登出后旧 access 令牌立即 401', afterLogout.http === 401, `http=${afterLogout.http}`);
const refreshAfterLogout = await call('POST', '/auth/refresh', { refreshToken: refreshB });
check('B3 登出后旧 refresh 换令牌 401', refreshAfterLogout.http === 401, `http=${refreshAfterLogout.http}`);

// ───────────────────────── 场景 C：员工离职 → 关联账号立即失效
const depts = await call('GET', '/depts/tree', undefined, adminToken);
function firstDeptId(nodes) {
  for (const n of nodes ?? []) {
    if (n.id) return n.id;
    const inner = firstDeptId(n.children ?? []);
    if (inner) return inner;
  }
  return null;
}
const deptId = firstDeptId(depts.data?.items ?? depts.data ?? []);
const empRes = await call(
  'POST',
  '/employees',
  {
    employeeNo: `SMOKE${stamp}`.toUpperCase().slice(0, 20),
    nameZh: `SMOKE离职${stamp}`,
    nameVi: `SMOKE ${stamp}`,
    deptId,
    hireDate: '2026-01-05',
    employeeType: 'STAFF',
  },
  adminToken,
);
check('C1 建临时员工成功', empRes.http === 201 || empRes.http === 200, `http=${empRes.http} ${empRes.message ?? ''}`);
const employeeId = empRes.data?.id;
if (employeeId) createdEmployees.push(employeeId);

const userC = await makeTempUser('c', { employeeId });
const loginC = await call('POST', '/auth/login', { username: userC.username, password: pwd });
const accessC = loginC.data?.accessToken;
check('C2 绑定员工的临时账号登录成功', loginC.http === 200 || loginC.http === 201, `http=${loginC.http}`);

const resign = await call('PATCH', `/employees/${employeeId}`, { employmentStatus: 'RESIGNED', leaveDate: '2026-11-30' }, adminToken);
check('C3 员工改为离职成功', resign.http === 200, `http=${resign.http} ${resign.message ?? ''}`);

const afterResign = await call('GET', '/auth/me', undefined, accessC);
check('C4 离职后关联账号旧 access 令牌立即 401', afterResign.http === 401, `http=${afterResign.http}`);

const userRow = await prisma.user.findUnique({ where: { id: userC.id }, select: { status: true, tokenVersion: true } });
check('C5 离职后账号落库为停用且版本已递增', userRow?.status === 0 && (userRow?.tokenVersion ?? 0) > 0, `status=${userRow?.status} tv=${userRow?.tokenVersion}`);

const reloginC = await call('POST', '/auth/login', { username: userC.username, password: pwd });
check('C6 离职账号不能再登录', reloginC.http === 403, `http=${reloginC.http}`);

// ───────────────────────── 回归：管理员主流程
const empList = await call('GET', '/employees?page=1&pageSize=5', undefined, adminToken);
check('R1 管理员读员工列表 200', empList.http === 200 && empList.code === 0, `http=${empList.http}`);
const adminLoginTv = decodeJwt(adminToken)?.tv;
check('R2 管理员令牌版本与库一致', adminLoginTv === adminRow.tokenVersion, `tv=${adminLoginTv}`);
// 上线前签发的旧令牌没有 tv，按 0 处理（避免部署时把所有人踢下线）
const legacyToken = signHs256({ sub: adminRow.id, username: adminRow.username, type: 'access' }, env.JWT_SECRET, 600);
const legacyMe = await call('GET', '/auth/me', undefined, legacyToken);
check(
  'R3 无 tv 的旧令牌按 0 处理（部署不踢人）',
  adminRow.tokenVersion === 0 ? legacyMe.http === 200 : legacyMe.http === 401,
  `http=${legacyMe.http} adminTv=${adminRow.tokenVersion}`,
);

// ───────────────────────── 清理（软删除临时数据）
for (const username of createdUsers) {
  const row = await prisma.user.findUnique({ where: { username }, select: { id: true } });
  if (row) await call('DELETE', `/users/${row.id}`, undefined, adminToken);
}
for (const id of createdEmployees) await call('DELETE', `/employees/${id}`, undefined, adminToken);
const leftUsers = await prisma.user.count({ where: { username: { contains: `_${stamp}` }, deletedAt: null } });
const leftEmp = await prisma.employee.count({ where: { employeeNo: `SMOKE${stamp}`.toUpperCase().slice(0, 20), deletedAt: null } });
check('Z1 临时数据已清理', leftUsers === 0 && leftEmp === 0, `users=${leftUsers} employees=${leftEmp}`);

await prisma.$disconnect();
const failed = results.filter((r) => !r.ok);
console.log(`\n==== ${results.length - failed.length}/${results.length} PASS ====`);
if (failed.length) {
  console.log('FAILED:', failed.map((f) => f.name).join(' / '));
  process.exit(1);
}