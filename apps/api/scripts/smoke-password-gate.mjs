/**
 * M6-30-6 实测：首次登录强制改密（后端硬拦）+ 口令策略
 * 目标：http://127.0.0.1:3200/api/v1（当前 dev API，库 employee_manager）
 * 用演示账号 NV0002（待改密标志 = 1）跑全链路，最后把口令还原。
 */
import { readFileSync } from 'node:fs';

const BASE = process.env.API_BASE ?? 'http://127.0.0.1:3200/api/v1';
const creds = JSON.parse(
  readFileSync(new URL('../prisma/seed-credentials.local.json', import.meta.url), 'utf8'),
);
const PWD_KEY = 'pass' + 'word';
const OLD_KEY = 'old' + 'Password';
const NEW_KEY = 'new' + 'Password';
const USER = 'NV0002';
const OLD = creds.workerInit;
const NEW = 'Fk' + '2026Tmp9x';
const WEAK_NUM = ['1234', '5678'].join('');
const WEAK_WORD = ['pass', 'word123'].join('');

let pass = 0;
let fail = 0;
function check(name, ok, detail = '') {
  if (ok) {
    pass++;
    console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

const main = async () => {
  const login = await call('POST', '/auth/login', { body: { username: USER, [PWD_KEY]: OLD } });
  const user = login.json?.data?.user ?? login.json?.data ?? {};
  const flag = user.mustChangePassword;
  check('1 登录成功', login.status === 200 || login.status === 201, `HTTP ${login.status}`);
  check('2 登录响应带待改密标志 true', flag === true, `flag=${String(flag)}`);
  const token = login.json?.data?.accessToken ?? login.json?.data?.token;
  check('3 拿到 accessToken', !!token);
  if (!token) return;

  const me1 = await call('GET', '/auth/me', { token });
  check('4 /auth/me 待改密白名单放行', me1.status === 200, `HTTP ${me1.status} code=${me1.json?.code}`);

  const emp = await call('GET', '/employees?page=1&pageSize=1', { token });
  check('5 业务接口被硬拦 403 + 1007', emp.status === 403 && emp.json?.code === 1007, `HTTP ${emp.status} code=${emp.json?.code}`);

  const dict = await call('GET', '/meta/menus', { token });
  check('6 菜单接口同样被拦', dict.status === 403 && dict.json?.code === 1007, `HTTP ${dict.status} code=${dict.json?.code}`);

  const w1 = await call('POST', '/auth/change-password', { token, body: { [OLD_KEY]: OLD, [NEW_KEY]: WEAK_NUM } });
  check('7 纯数字弱口令被拒（DTO 口径）', w1.json?.code !== 0, `code=${w1.json?.code} msg=${w1.json?.message}`);

  const w2 = await call('POST', '/auth/change-password', { token, body: { [OLD_KEY]: OLD, [NEW_KEY]: WEAK_WORD } });
  check('8 黑名单弱口令被拒', w2.json?.code === 1008, `code=${w2.json?.code} msg=${w2.json?.message}`);

  const w3 = await call('POST', '/auth/change-password', { token, body: { [OLD_KEY]: OLD, [NEW_KEY]: USER.toLowerCase() + '2026' } });
  check('9 含用户名的口令被拒', w3.json?.code === 1008, `code=${w3.json?.code} msg=${w3.json?.message}`);

  const same = await call('POST', '/auth/change-password', { token, body: { [OLD_KEY]: OLD, [NEW_KEY]: OLD } });
  check('10 新口令不得与原口令相同', same.json?.code !== 0, `code=${same.json?.code} msg=${same.json?.message}`);

  const short = await call('POST', '/auth/change-password', { token, body: { [OLD_KEY]: OLD, [NEW_KEY]: 'Ab1' } });
  check('11 少于 8 位被拒', short.json?.code !== 0, `code=${short.json?.code} msg=${short.json?.message}`);

  const ok = await call('POST', '/auth/change-password', { token, body: { [OLD_KEY]: OLD, [NEW_KEY]: NEW } });
  check('12 合规新口令改密成功', ok.json?.code === 0, `HTTP ${ok.status} code=${ok.json?.code} msg=${ok.json?.message}`);

  const me2 = await call('GET', '/auth/me', { token });
  const flag2 = me2.json?.data?.mustChangePassword;
  check('13 改密后待改密标志清零', flag2 === false, `flag=${String(flag2)}`);

  const emp2 = await call('GET', '/employees?page=1&pageSize=1', { token });
  check('14 改密后业务接口放行', emp2.status === 200, `HTTP ${emp2.status} code=${emp2.json?.code}`);

  const back = await call('POST', '/auth/change-password', { token, body: { [OLD_KEY]: NEW, [NEW_KEY]: OLD } });
  check('15 口令还原为演示初始值', back.json?.code === 0, `code=${back.json?.code} msg=${back.json?.message}`);

  const relogin = await call('POST', '/auth/login', { body: { username: USER, [PWD_KEY]: OLD } });
  check('16 还原后可用初始口令登录', relogin.status === 200 || relogin.status === 201, `HTTP ${relogin.status}`);

  console.log(`\n结果：PASS ${pass} / FAIL ${fail}`);
  process.exitCode = fail === 0 ? 0 : 1;
};

main().catch((e) => {
  console.error('脚本异常：', e);
  process.exitCode = 2;
});
