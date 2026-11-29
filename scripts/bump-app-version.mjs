/**
 * 同步应用版本号：更新 miniprogram/config/app-version.ts 与 package.json。
 * 用法：node scripts/bump-app-version.mjs <版本号>
 * 例：  node scripts/bump-app-version.mjs 0.1.4.0
 *
 * 版本号格式：x.y.z（数字点分，>= 3 段）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+(\.\d+)?$/.test(version)) {
  console.error('用法: node scripts/bump-app-version.mjs <版本号>  （如 0.1.4.0）');
  process.exit(1);
}

const versionFile = join(root, 'miniprogram/config/app-version.ts');
const packageFile = join(root, 'package.json');

const versionSource = `/**
 * 当前应用版本号。
 * 由 scripts/bump-app-version.mjs 自动同步（上传体验版前执行）。
 * 不要手动修改此文件——请运行：node scripts/bump-app-version.mjs <版本号>
 */
export const APP_VERSION = '${version}';
`;

writeFileSync(versionFile, versionSource, 'utf8');

const pkg = JSON.parse(readFileSync(packageFile, 'utf8'));
pkg.version = version;
writeFileSync(packageFile, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

console.log(`✅ APP_VERSION 已同步为 ${version}`);
console.log(`  ${versionFile}`);
console.log(`  ${packageFile}`);
