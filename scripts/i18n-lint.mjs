#!/usr/bin/env node
/**
 * M6-04 三语词条静态校对（scripts/i18n-lint.mjs）
 *
 * 作用：加载 apps/web/src/locales/*.ts，把 zh-CN / vi-VN / en-US 三份词条拍平成
 * 「点号路径 → 文案」，输出四类问题：
 *   1) missing       某语言缺失的 key
 *   2) extra         某语言多出（另两种语言没有）的 key
 *   3) placeholder   同一 key 三语占位符集合不一致（{name} / {count} 之类）
 *   4) untranslated  vi/en 文案与 zh 完全相同，且 zh 含中文（漏翻）
 *
 * 用法：node scripts/i18n-lint.mjs [--json=输出路径] [--limit=每条明细展示上限]
 * 退出码：0 = 无问题；1 = 有问题（便于流水线接入）
 */
import { readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const LOCALES = ['zh-CN', 'vi-VN', 'en-US'];
const DIR = path.resolve('apps/web/src/locales');

const args = process.argv.slice(2);
const argOf = (name, def) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};
const jsonOut = argOf('json', '_work/i18n-report.json');
const limit = Number(argOf('limit', '40'));

const HAN = /[\u4e00-\u9fa5]/;
const PLACEHOLDER = /\{[^{}]+\}|\$\{[^{}]+\}|%[sd]/g;

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

function placeholdersOf(value) {
  if (typeof value !== 'string') return [];
  return [...new Set(value.match(PLACEHOLDER) ?? [])].sort();
}

const files = (await readdir(DIR)).filter((f) => f.endsWith('.ts') && f !== 'index.ts').sort();
const merged = Object.fromEntries(LOCALES.map((l) => [l, {}]));
const loaded = [];
const skipped = [];

for (const file of files) {
  const base = file.replace(/\.ts$/, '');
  let mod;
  try {
    mod = await import(pathToFileURL(path.join(DIR, file)).href);
  } catch (err) {
    skipped.push({ file, reason: String(err?.message ?? err).split('\n')[0] });
    continue;
  }
  const candidates = Object.values(mod).filter((v) => v && typeof v === 'object');
  if (candidates.length === 0) continue;

  // 形态 A：文件内直接含三种语言（大多数）
  const withLocales = candidates.find((v) => LOCALES.some((l) => l in v));
  if (withLocales) {
    for (const l of LOCALES) {
      if (withLocales[l]) Object.assign(merged[l], flatten(withLocales[l], base));
    }
    loaded.push({ file, shape: 'inline-3-locale' });
    continue;
  }

  // 形态 B：文件名即语言（zh-CN.ts / vi-VN.ts / en-US.ts）
  const byName = LOCALES.find((l) => base === l || base === l.replace('-', ''));
  if (byName) {
    Object.assign(merged[byName], flatten(candidates[0]));
    loaded.push({ file, shape: 'per-locale-file', locale: byName });
    continue;
  }

  // 形态 C：命名空间文件（如 examGrading.ts 只导出一份），不能判断语言，跳过并记录
  skipped.push({ file, reason: '未识别语言归属（既非三语同文件，也非按语言拆文件）' });
}

const flat = Object.fromEntries(LOCALES.map((l) => [l, flatten(merged[l])]));
const keysOf = Object.fromEntries(LOCALES.map((l) => [l, new Set(Object.keys(flat[l]))]));
const allKeys = [...new Set(LOCALES.flatMap((l) => [...keysOf[l]]))].sort();

const missing = [];
const placeholder = [];
const untranslated = [];

for (const key of allKeys) {
  const absent = LOCALES.filter((l) => !keysOf[l].has(key));
  if (absent.length) missing.push({ key, absent });
  if (absent.length === 0) {
    const maps = LOCALES.map((l) => placeholdersOf(flat[l][key]).join('|'));
    if (new Set(maps).size > 1) {
      placeholder.push({
        key,
        detail: Object.fromEntries(LOCALES.map((l, i) => [l, maps[i] || '(无)'])),
      });
    }
  }
  const zh = flat['zh-CN'][key];
  if (typeof zh === 'string' && HAN.test(zh)) {
    for (const l of ['vi-VN', 'en-US']) {
      const v = flat[l][key];
      if (typeof v === 'string' && v.trim() === zh.trim()) untranslated.push({ key, locale: l, value: zh });
    }
  }
}

const extra = LOCALES.map((l) => ({
  locale: l,
  // 只剩该语言有的 key（另两种都没有）视为多余
  keys: [...keysOf[l]].filter((k) => LOCALES.filter((o) => o !== l).every((o) => !keysOf[o].has(k))).sort(),
})).filter((x) => x.keys.length);

const counts = Object.fromEntries(LOCALES.map((l) => [l, keysOf[l].size]));
const report = {
  generatedAt: new Date().toISOString(),
  dir: DIR,
  loadedFiles: loaded.length,
  skippedFiles: skipped,
  keyCounts: counts,
  uniqueKeys: allKeys.length,
  problems: {
    missing: missing.length,
    extra: extra.reduce((n, x) => n + x.keys.length, 0),
    placeholder: placeholder.length,
    untranslated: untranslated.length,
  },
  missing,
  extra,
  placeholder,
  untranslated,
};

await mkdir(path.dirname(path.resolve(jsonOut)), { recursive: true });
await writeFile(path.resolve(jsonOut), JSON.stringify(report, null, 2), 'utf8');

const show = (arr) => arr.slice(0, limit);
console.log(`加载 ${loaded.length} 个词条文件，跳过 ${skipped.length} 个`);
if (skipped.length) for (const s of show(skipped)) console.log(`  跳过 ${s.file}：${s.reason}`);
console.log(`key 数量：${LOCALES.map((l) => `${l}=${counts[l]}`).join('  ')}；并集 ${allKeys.length}`);
console.log(`问题：缺失 ${report.problems.missing} / 多余 ${report.problems.extra} / 占位符不一致 ${report.problems.placeholder} / 未翻译 ${report.problems.untranslated}`);
if (missing.length) {
  console.log('\n[缺失 key]');
  for (const m of show(missing)) console.log(`  ${m.key}  ← 缺 ${m.absent.join(',')}`);
}
if (placeholder.length) {
  console.log('\n[占位符不一致]');
  for (const p of show(placeholder)) console.log(`  ${p.key}  ${JSON.stringify(p.detail)}`);
}
if (untranslated.length) {
  console.log('\n[未翻译]');
  for (const u of show(untranslated)) console.log(`  ${u.locale} ${u.key} = ${u.value}`);
}
console.log(`\n完整报告：${jsonOut}`);
process.exit(report.problems.missing + report.problems.extra + report.problems.placeholder + report.problems.untranslated > 0 ? 1 : 0);