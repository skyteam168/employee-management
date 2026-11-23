// 给 ESM 产物打上 type:module 标记，供 Vite / 浏览器端按 ESM 解析
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, '../dist/esm');
mkdirSync(target, { recursive: true });
writeFileSync(resolve(target, 'package.json'), `${JSON.stringify({ type: 'module' }, null, 2)}\n`);
console.log('[shared] dist/esm/package.json written');