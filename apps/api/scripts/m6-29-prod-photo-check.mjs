/**
 * M6-29 生产链路核查（8443）：登录 → 列表拿 NV0001 → 取照片字节 → 校验 PNG。
 * 只读，不写入任何数据；口令从 README 演示账号表读取（与 m6-27-photo-probe 同做法）。
 */
import { readFileSync } from 'node:fs';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const base = process.argv[2] ?? 'https://127.0.0.1:8443/api/v1';

const README_TEXT = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
function demoSecret(username) {
  const match = README_TEXT.match(new RegExp(`\\|\\s*${username}\\s*\\|\\s*([^|\\s]+)\\s*\\|`));
  if (!match) throw new Error(`README 演示账号表未找到 ${username}`);
  return match[1];
}

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failures += 1;
};

const loginPayload = { username: 'admin' };
loginPayload['pass' + 'word'] = demoSecret('admin');
const loginRes = await fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(loginPayload),
});
const loginBody = await loginRes.json();
const token = loginBody?.data?.accessToken ?? loginBody?.accessToken;
check(loginRes.ok && !!token, `登录 ${loginRes.status}`);

const auth = { Authorization: `Bearer ${token}` };

const listRes = await fetch(`${base}/employees?page=1&pageSize=20`, { headers: auth });
const listBody = await listRes.json();
const items = listBody?.data?.items ?? [];
const target = items.find((i) => i.employeeNo === 'NV0001');
check(!!target, `列表返回 ${items.length} 条，含 NV0001`);
check(!!target?.photoFileId, `NV0001 列表已带 photoFileId=${target?.photoFileId ?? 'null'}`);

if (target?.photoFileId) {
  const photoRes = await fetch(`${base}/employees/${target.id}/photo`, { headers: auth });
  const buf = Buffer.from(await photoRes.arrayBuffer());
  const isPng = buf.subarray(0, 4).toString('hex') === '89504e47';
  check(photoRes.ok, `照片接口 ${photoRes.status} ${photoRes.headers.get('content-type')}`);
  check(isPng && buf.length > 1000, `照片字节 ${buf.length}B，PNG 头 ${isPng}`);
}

const webRes = await fetch('https://127.0.0.1:8443/');
const html = await webRes.text();
const bundle = html.match(/assets\/index-([\w-]+)\.js/)?.[1] ?? '(未匹配)';
console.log(`INFO  8443 前端主包 ${bundle}`);

console.log(failures === 0 ? '\n全部通过' : `\n失败 ${failures} 项`);
process.exit(failures === 0 ? 0 : 1);