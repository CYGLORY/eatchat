/**
 * 安装每个云函数各自的依赖。
 *
 * 云函数依赖是**按目录隔离**的（`cloudfunctions/<name>/node_modules`），
 * 不随根目录 `npm ci` 安装。新克隆仓库后必须先跑这个脚本，
 * 否则 `npm run typecheck` 与云函数相关测试会因为找不到
 * `@cloudbase/manager-node`、`cos-nodejs-sdk-v5`、`jimp` 等而失败。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'cloudfunctions';

function listFunctionDirs() {
  if (!existsSync(ROOT)) return [];
  return readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(ROOT, entry.name))
    .filter((dir) => existsSync(join(dir, 'package.json')));
}

function install(dir) {
  const hasLock = existsSync(join(dir, 'package-lock.json'));
  const args = hasLock
    ? ['ci', '--no-audit', '--no-fund']
    : ['install', '--no-audit', '--no-fund'];
  process.stdout.write(`\n▶ ${dir}  (npm ${args[0]})\n`);
  const result = spawnSync('npm', args, { cwd: dir, stdio: 'inherit', shell: true });
  if (result.status !== 0) {
    console.error(`✗ ${dir} 安装失败（退出码 ${result.status}）`);
    process.exitCode = 1;
  }
}

const dirs = listFunctionDirs();
if (dirs.length === 0) {
  console.log('没有找到云函数目录，跳过。');
} else {
  console.log(`共 ${dirs.length} 个云函数需要安装依赖`);
  dirs.forEach(install);
  console.log('\n完成。注意：`cloudfunctions/*/node_modules` 已被 gitignore，不会进入仓库。');
}
