#!/usr/bin/env node
/**
 * M6-30-4 密钥轮换：把库内已加密字段从「旧主密钥」重加密到「新主密钥」。
 *
 * 为什么需要这个脚本：
 *   - `FIELD_ENCRYPT_KEY`（AES-256-GCM）加密了 `hr_employee.idCardNo`；
 *   - `WEBHOOK_SECRET_KEY` 加密了 `webhook_subscription.secretCipher`；
 *   直接换 .env 里的密钥会让这些字段永远解不开（GCM 认证失败），
 *   所以顺序必须是：生成新钥 → 本脚本重加密 → 把新钥写进 .env.prod → 重建容器。
 *
 * 用法（在仓库根执行，默认只读 dry-run）：
 *   node apps/api/scripts/m6-30-4-rekey.mjs \
 *        --old-env infra/.env.prod.bak.20261128-103000 \
 *        --new-env infra/.env.prod \
 *        [--apply]
 *
 * 说明：
 *   - 旧/新密钥都从 .env 文件读取，不出现在命令行、不打印明文；
 *   - 幂等：已用新钥加密的行会被识别为 up-to-date 并跳过；
 *   - 逐行事务：单行失败不影响其它行，最后按失败数返回退出码（0 全通过 / 1 有失败）。
 */

import { readFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function parseArgs(argv) {
  const args = { apply: false, oldEnv: '', newEnv: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--old-env') args.oldEnv = argv[++i] ?? '';
    else if (a === '--new-env') args.newEnv = argv[++i] ?? '';
    else if (a === '--help' || a === '-h') {
      console.log('用法: node m6-30-4-rekey.mjs --old-env <旧 .env> --new-env <新 .env> [--apply]');
      process.exit(0);
    }
  }
  if (!args.oldEnv || !args.newEnv) {
    console.error('缺少参数：--old-env 与 --new-env 都是必填（可用 --apply 才真正写库）');
    process.exit(2);
  }
  return args;
}

/** 读取 .env 文件为对象（忽略注释、空行、引号） */
function parseEnvFile(path) {
  const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  const map = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map[key] = value;
  }
  return map;
}

/** FIELD_ENCRYPT_KEY：必须是 64 位十六进制（crypto.util.ts 的硬约束） */
function resolveFieldKey(env, label) {
  const hex = (env.FIELD_ENCRYPT_KEY ?? '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`${label} 的 FIELD_ENCRYPT_KEY 不是 64 位十六进制，无法参与重加密`);
  }
  return Buffer.from(hex, 'hex');
}

/** WEBHOOK_SECRET_KEY：64 位十六进制按 hex 用，其它字符串取 sha256；缺省回退 JWT_SECRET 派生（同 OutboxSecretService）。
 *  返回候选列表：历史上可能因 WEBHOOK_SECRET_KEY 尚未配置而用兜底派生密钥加密，
 *  所以轮换时要两个候选都试（先显式配置的，再兜底派生的）。 */
function resolveWebhookKeys(env, label) {
  const out = [];
  const configured = (env.WEBHOOK_SECRET_KEY ?? '').trim();
  if (configured) {
    out.push({
      label: 'WEBHOOK_SECRET_KEY',
      key: /^[0-9a-fA-F]{64}$/.test(configured)
        ? Buffer.from(configured, 'hex')
        : createHash('sha256').update(configured, 'utf8').digest(),
    });
  }
  const jwt = (env.JWT_SECRET ?? '').trim();
  if (jwt) {
    out.push({
      label: 'sha256(flyknit-webhook:+JWT_SECRET) 兜底派生',
      key: createHash('sha256').update(`flyknit-webhook:${jwt}`, 'utf8').digest(),
    });
  }
  if (!out.length) throw new Error(`${label} 的 WEBHOOK_SECRET_KEY 与 JWT_SECRET 都为空`);
  return out;
}

function encryptWith(key, plain) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(
    '.',
  );
}

function decryptWith(key, payload) {
  const [ivB64, tagB64, dataB64] = String(payload).split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('密文格式不合法');
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString(
    'utf8',
  );
}

function tryDecrypt(key, payload) {
  try {
    return { ok: true, plain: decryptWith(key, payload) };
  } catch (error) {
    return { ok: false, error: String(error.message).slice(0, 120) };
  }
}

const args = parseArgs(process.argv.slice(2));
const oldEnv = parseEnvFile(args.oldEnv);
const newEnv = parseEnvFile(args.newEnv);

const failure = [];
const stats = { employee: { total: 0, migrated: 0, uptodate: 0, failed: 0 }, webhook: { total: 0, migrated: 0, uptodate: 0, failed: 0 } };
const prisma = new PrismaClient({ log: [] });

/** 通用重加密：返回 'migrated' | 'uptodate' | 'failed'
 *  oldKeys 为候选旧密钥数组（webhook 历史上可能用兜底派生密钥加密） */
async function rekeyRow({ payload, oldKeys, newKey, label, apply, write }) {
  // 1) 已经是新钥：跳过（幂等）
  const asNew = tryDecrypt(newKey, payload);
  if (asNew.ok) return { state: 'uptodate', plain: asNew.plain };

  // 2) 逐个候选旧钥试解，全部失败说明这行本来就坏了，不能动
  let plain = null;
  const errors = [];
  for (const candidate of oldKeys) {
    const asOld = tryDecrypt(candidate.key, payload);
    if (asOld.ok) {
      plain = asOld.plain;
      break;
    }
    errors.push(`${candidate.label}: ${asOld.error}`);
  }
  if (plain === null) {
    failure.push(`${label}: 所有候选旧钥都解不开（${errors.join(' / ')}）`);
    return { state: 'failed' };
  }

  const next = encryptWith(newKey, plain);
  const verify = tryDecrypt(newKey, next);
  if (!verify.ok || verify.plain !== plain) {
    failure.push(`${label}: 新密文回读校验不一致`);
    return { state: 'failed' };
  }
  if (apply) await write(next);
  return { state: 'migrated', plain };
}

try {
  const oldFieldKey = resolveFieldKey(oldEnv, '旧环境');
  const newFieldKey = resolveFieldKey(newEnv, '新环境');
  const oldHookKeys = resolveWebhookKeys(oldEnv, '旧环境');
  const newHookKey = resolveWebhookKeys(newEnv, '新环境')[0].key;

  // ---------- 1) hr_employee.idCardNo ----------
  const employees = await prisma.employee.findMany({
    where: { idCardNo: { not: null } },
    select: { id: true, employeeNo: true, idCardNo: true },
  });
  stats.employee.total = employees.length;
  for (const row of employees) {
    const r = await rekeyRow({
      payload: row.idCardNo ?? '',
      oldKeys: [{ label: 'FIELD_ENCRYPT_KEY', key: oldFieldKey }],
      newKey: newFieldKey,
      label: `hr_employee ${row.employeeNo}`,
      apply: args.apply,
      write: (cipher) =>
        prisma.employee.update({ where: { id: row.id }, data: { idCardNo: cipher } }),
    });
    stats.employee[r.state] += 1;
  }

  // ---------- 2) webhook_subscription.secretCipher ----------
  const subs = await prisma.webhookSubscription.findMany({
    select: { id: true, name: true, secretCipher: true, secretLast4: true },
  });
  stats.webhook.total = subs.length;
  for (const row of subs) {
    const r = await rekeyRow({
      payload: row.secretCipher,
      oldKeys: oldHookKeys,
      newKey: newHookKey,
      label: `webhook_subscription ${row.name}`,
      apply: args.apply,
      write: (cipher) =>
        prisma.webhookSubscription.update({ where: { id: row.id }, data: { secretCipher: cipher } }),
    });
    if (r.state !== 'failed' && r.plain && r.plain.slice(-4) !== row.secretLast4) {
      failure.push(
        `webhook_subscription ${row.name}: 明文尾 4 位与 secretLast4 不一致（数据可能被人工改过）`,
      );
    }
    stats.webhook[r.state] += 1;
  }
} catch (error) {
  console.error('✗ 中止：' + error.message);
  await prisma.$disconnect();
  process.exit(1);
}

await prisma.$disconnect();

const mode = args.apply ? '已写入' : 'dry-run（未写入）';
console.log('');
console.log(`== M6-30-4 重加密 ${mode} ==`);
console.log(
  `hr_employee.idCardNo        共 ${stats.employee.total} 行 → 迁移 ${stats.employee.migrated} / 已是新钥 ${stats.employee.uptodate} / 失败 ${stats.employee.failed}`,
);
console.log(
  `webhook_subscription.secret 共 ${stats.webhook.total} 行 → 迁移 ${stats.webhook.migrated} / 已是新钥 ${stats.webhook.uptodate} / 失败 ${stats.webhook.failed}`,
);
if (failure.length) {
  console.log('');
  console.log('失败明细：');
  for (const f of failure) console.log('  - ' + f);
}
if (!args.apply && stats.employee.migrated + stats.webhook.migrated > 0) {
  console.log('');
  console.log('以上为预演结果，确认无误后加 --apply 真正写入。');
}
process.exit(failure.length ? 1 : 0);