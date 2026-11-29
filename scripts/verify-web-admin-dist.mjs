/**
 * 部署前守卫：确认 dist 是「有效产物」。
 *
 * 背景（踩过两次的坑）：VITE_CLOUDBASE_PUBLISHABLE_KEY 来自被 gitignore 的
 * web-admin/.env.local。该文件缺失时 vite build 不报错，而是静默产出
 * accessKey 为空字符串的产物；一旦部署，线上后台所有云函数调用都会失败。
 *
 * 用法：cd web-admin && node ../scripts/verify-web-admin-dist.mjs
 * 退出码 0 = 可部署；1 = 中止部署。
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'web-admin';
const distDir = join(root, 'dist');
const assetsDir = join(distDir, 'assets');
const problems = [];
const notes = [];

if (!existsSync(join(distDir, 'index.html'))) {
  console.error(`✗ 找不到 ${distDir}/index.html，先运行 npm run build`);
  process.exit(1);
}

const html = readFileSync(join(distDir, 'index.html'), 'utf8');
const entry = html.match(/src="\/assets\/(index-[^"]+\.js)"/)?.[1];
if (!entry) {
  problems.push('index.html 里找不到入口 chunk 引用');
} else {
  notes.push(`入口 chunk: ${entry}`);
  const entryPath = join(assetsDir, entry);
  if (!existsSync(entryPath)) {
    problems.push(`入口 chunk 不存在：assets/${entry}`);
  } else {
    const js = readFileSync(entryPath, 'utf8');

    // 1) CloudBase publishable key 必须已注入
    const m = js.match(/cloudbase-d8g56garxf565ee8a",\w+="([^"]*)"/);
    if (!m) {
      problems.push('入口里找不到 CloudBase env 初始化片段，产物结构异常');
    } else if (m[1].length < 20) {
      problems.push(
        'CloudBase publishable key 为空 —— 缺 web-admin/.env.local（该文件被 gitignore）。\n' +
        '    后果：线上后台云函数调用全部失败。\n' +
        '    修复：在 web-admin/.env.local 写入 VITE_CLOUDBASE_PUBLISHABLE_KEY=<publishable key> 后重新构建。'
      );
    } else {
      notes.push(`publishable key 已注入（长度 ${m[1].length}）`);
    }

    // 2) 已知回归：callFunction 信封字段必须是 result，不是 data
    if (/const\{data:\w+\}=await \w+\.callFunction/.test(js)) {
      problems.push('检测到 callFunction 取 data 字段（历史上应为 result），自动补全会整页报错');
    }
  }
}

// 3) 入口引用的其余 chunk 是否都在 dist 里（避免“只传了一半”）
if (entry && existsSync(join(assetsDir, entry))) {
  const js = readFileSync(join(assetsDir, entry), 'utf8');
  const refs = [...js.matchAll(/["']\.\/([A-Za-z0-9_.-]+\.js)["']/g)].map((x) => x[1]);
  const missing = [...new Set(refs)].filter((f) => !existsSync(join(assetsDir, f)));
  if (missing.length) {
    problems.push(`入口引用了 ${missing.length} 个不存在的 chunk：${missing.slice(0, 3).join(', ')}…`);
  } else {
    notes.push(`入口引用的 ${new Set(refs).size} 个 chunk 均在 dist 中`);
  }
}

const stale = existsSync(assetsDir) ? readdirSync(assetsDir).length : 0;
notes.push(`dist/assets 现有 ${stale} 个文件（历史产物未清理，属正常）`);

for (const n of notes) console.log('  ·', n);
if (problems.length) {
  console.error('\n✗ 产物校验未通过，已阻止部署：');
  for (const p of problems) console.error('  -', p);
  process.exit(1);
}
console.log('\n✓ 产物校验通过，可以部署');
