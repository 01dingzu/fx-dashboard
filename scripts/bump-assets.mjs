/**
 * 给 index.html 里的本地 css/js 引用追加内容 hash 版本号（?v=xxxxxxxx）。
 *
 * 为什么用内容 hash 而不是 commit sha：
 *   - 纯静态站点无构建步骤，hash 可直接由文件内容算出，不依赖 git 状态；
 *   - 内容没变则版本号不变，浏览器继续用缓存；每日 data/*.json 更新不会改动 index.html。
 *
 * 用法：
 *   node scripts/bump-assets.mjs          改写 index.html
 *   node scripts/bump-assets.mjs --check  只校验是否已与内容一致（退出码 1 表示需要重跑）
 *
 * 前端代码有改动时：node scripts/bump-assets.mjs → commit → push。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = path.join(ROOT, 'index.html');
const CHECK = process.argv.includes('--check');

const original = fs.readFileSync(HTML, 'utf8');
// 只匹配本地 css/ 与 js/ 资源；CDN 与 data/*.json 由各自地址/ETag 管理，不在此列
const RE = /((?:href|src)=")((?:css|js)\/[^"?]+)(?:\?v=[0-9a-f]+)?(")/g;

const seen = new Map();
const next = original.replace(RE, (match, pre, rel, post) => {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) throw new Error(`missing asset: ${rel}`);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 8);
  seen.set(rel, hash);
  return `${pre}${rel}?v=${hash}${post}`;
});

if (CHECK) {
  const stale = next !== original;
  console.log(stale ? `STALE: ${seen.size} 个资源版本号需更新` : `OK: ${seen.size} 个资源版本号均为最新`);
  process.exit(stale ? 1 : 0);
}

if (next !== original) fs.writeFileSync(HTML, next);
for (const [rel, hash] of seen) console.log(`${rel.padEnd(24)} ?v=${hash}`);
console.log(next === original ? 'unchanged' : `updated ${seen.size} assets`);
