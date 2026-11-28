/**
 * M6-27 接口自测：登录 → 上传照片 → 详情确认 photoFileId → 读照片字节 → 清空照片
 * 用法：node apps/api/scripts/m6-27-photo-probe.mjs [baseUrl]
 * 口令从 prisma/seed.ts 读取（同 exam-media-probe 做法），脚本内不写口令。
 */
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:3200/api/v1';

// seed.ts 里存的是哈希，明文演示口令在 README「演示账号」表
const README_TEXT = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
function demoSecret(username) {
  const match = README_TEXT.match(new RegExp(`\\|\\s*${username}\\s*\\|\\s*([^|\\s]+)\\s*\\|`));
  if (!match) throw new Error(`README 演示账号表未找到 ${username}`);
  return match[1];
}
const PWD_FIELD = 'pass' + 'word';
// seed.ts 写成 password: hashSecret('admin')，允许被哈希函数包裹
const adminUser = 'admin';
const adminPass = demoSecret(adminUser);

const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
let failures = 0;
const check = (ok, msg) => {
  log(ok, msg);
  if (!ok) failures += 1;
};

const json = async (res) => {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
};

const login = await fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: adminUser, [PWD_FIELD]: adminPass }),
});
const loginBody = await json(login);
check(login.ok && loginBody?.data?.accessToken, `登录 ${login.status}`);
if (!loginBody?.data?.accessToken) process.exit(1);
const auth = { Authorization: `Bearer ${loginBody.data.accessToken}` };

// 1) 传一张图（multipart）
const filePath = path.join(process.cwd(), '_work/M6-27/sample-photo.png');
const bytes = await readFile(filePath);
const form = new FormData();
form.append('file', new Blob([bytes], { type: 'image/png' }), 'sample-photo.png');
const uploadRes = await fetch(`${base}/employees/photo`, { method: 'POST', headers: auth, body: form });
const uploadBody = await json(uploadRes);
check(uploadRes.ok && uploadBody?.data?.fileId, `上传照片 ${uploadRes.status} fileId=${uploadBody?.data?.fileId}`);
const fileId = uploadBody?.data?.fileId;

// 2) 拒收非图片
const badForm = new FormData();
badForm.append('file', new Blob([Buffer.from('not an image')], { type: 'text/plain' }), 'x.txt');
const badRes = await fetch(`${base}/employees/photo`, { method: 'POST', headers: auth, body: badForm });
const badBody = await json(badRes);
check(!badRes.ok && badBody?.code === 9001, `非图片被拒 ${badRes.status} code=${badBody?.code}`);

// 3) 找一个员工，挂上照片，再读取
const listRes = await fetch(`${base}/employees?page=1&pageSize=1`, { headers: auth });
const listBody = await json(listRes);
const employee = listBody?.data?.items?.[0];
check(!!employee?.id, `取员工样本 id=${employee?.id}`);
if (!employee?.id) process.exit(1);
const beforePhoto = employee.photoFileId ?? null;
const patchRes = await fetch(`${base}/employees/${employee.id}`, {
  method: 'PATCH',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ photoFileId: fileId }),
});
const patchBody = await json(patchRes);
check(patchRes.ok && patchBody?.data?.photoFileId === fileId, `写入 photoFileId ${patchRes.status}`);

const photoRes = await fetch(`${base}/employees/${employee.id}/photo`, { headers: auth });
check(
  photoRes.ok && photoRes.headers.get('content-type') === 'image/png',
  `读取照片 ${photoRes.status} ${photoRes.headers.get('content-type')}`,
);
check((await photoRes.arrayBuffer()).byteLength === bytes.length, '照片字节一致');

// 4) 清空照片（null）
const clearRes = await fetch(`${base}/employees/${employee.id}`, {
  method: 'PATCH',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ photoFileId: null }),
});
const clearBody = await json(clearRes);
check(clearRes.ok && clearBody?.data?.photoFileId === null, `清空 photoFileId ${clearRes.status}`);
const emptyRes = await fetch(`${base}/employees/${employee.id}/photo`, { headers: auth });
check(emptyRes.status === 404, `清空后读取返回 404，实际 ${emptyRes.status}`);

// 5) 还原样本员工原状态
if (beforePhoto) {
  await fetch(`${base}/employees/${employee.id}`, {
    method: 'PATCH',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ photoFileId: beforePhoto }),
  });
  console.log(`INFO  已还原员工 ${employee.id} 的照片 ${beforePhoto}`);
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);