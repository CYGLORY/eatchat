#!/usr/bin/env node
// scripts/git-ref-guard.mjs
// Git 仓库保护巡检：检测并修复被外部进程破坏的分支引用。
// 背景：外部进程（WorkBuddy safe-delete 机制）会反复删除 .git/refs/heads/ 目录，
// 导致 git 报 "no commits yet" / "current branch appears to be broken"。
// 用法：node scripts/git-ref-guard.mjs [--fix]   （--fix 自动修复，默认只报告）
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const gitDir = path.join(root, '.git');
const branch = 'refs/heads/codex/home-map-location';
const branchFile = path.join(gitDir, ...branch.split('/'));
const packedRefsPath = path.join(gitDir, 'packed-refs');
const reflogPath = path.join(gitDir, 'logs', ...branch.split('/'));
const allowFix = process.argv.includes('--fix');

function run(cmd) {
  try {
    return execSync(cmd, { cwd: root, encoding: 'utf-8' }).trim();
  } catch {
    return '';
  }
}

function latestReflogSha() {
  try {
    const lines = fs.readFileSync(reflogPath, 'utf-8').trim().split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const sha = lines[i].split(' ')[1];
      if (sha && /^[0-9a-f]{40}$/.test(sha)) return sha;
    }
  } catch { /* reflog 不存在 */ }
  return '';
}

function packedRefLine(sha) {
  return `${sha} ${branch}`;
}

function syncPackedRefs(sha) {
  let content = '';
  if (fs.existsSync(packedRefsPath)) {
    content = fs.readFileSync(packedRefsPath, 'utf-8');
  }
  // 去掉注释、空行、以及所有旧的 branch 行（避免重复），再追加新行
  const lines = content.split('\n')
    .filter((line) => line && !line.startsWith('#') && line.trim() && !line.trim().endsWith(` ${branch}`))
    .map((line) => line.trim());
  lines.push(packedRefLine(sha));
  // packed-refs 必须按 refname 排序，否则 git 报 BUG
  lines.sort((a, b) => a.split(' ')[1].localeCompare(b.split(' ')[1]));
  const header = '# pack-refs with: peeled fully-peeled sorted';
  fs.writeFileSync(packedRefsPath, [header, ...lines, ''].join('\n'));
}

const report = {
  branch,
  headOk: false,
  refFileOk: false,
  packedRefOk: false,
  latest: '',
  action: 'none'
};

// 1. HEAD 是否可解析
const head = run('git rev-parse HEAD');
report.headOk = Boolean(head);
if (report.headOk) report.latest = head;

// 2. refs 文件是否存在且为完整 SHA
if (fs.existsSync(branchFile)) {
  const content = fs.readFileSync(branchFile, 'utf-8').trim();
  report.refFileOk = /^[0-9a-f]{40}$/.test(content);
}

// 3. packed-refs 是否包含分支且为完整 SHA
if (fs.existsSync(packedRefsPath)) {
  const content = fs.readFileSync(packedRefsPath, 'utf-8');
  const match = content.split('\n').find((line) => line.trim().endsWith(branch));
  report.packedRefOk = Boolean(match && /^[0-9a-f]{40} refs\/heads\/codex\/home-map-location$/.test(match.trim()));
}

// 4. 定位最新有效提交：优先 reflog（真实提交记录），其次 HEAD，再 packed-refs
const fromReflog = latestReflogSha();
if (fromReflog && run(`git cat-file -t ${fromReflog}`)) {
  report.latest = fromReflog;
}
if (!report.latest && head) report.latest = head;
if (!report.latest) {
  try {
    const content = fs.readFileSync(packedRefsPath, 'utf-8');
    const match = content.split('\n').find((line) => line.trim().endsWith(branch));
    if (match) {
      const sha = match.trim().split(' ')[0];
      if (run(`git cat-file -t ${sha}`)) report.latest = sha;
    }
  } catch { /* packed-refs 缺失 */ }
}

const needsFix = !report.headOk
  || !report.refFileOk
  || !report.packedRefOk
  || !report.latest
  || (report.latest && head && report.latest !== head);

if (needsFix && report.latest) {
  if (allowFix) {
    fs.mkdirSync(path.dirname(branchFile), { recursive: true });
    fs.writeFileSync(branchFile, `${report.latest}\n`);
    fs.writeFileSync(path.join(gitDir, 'HEAD'), `ref: ${branch}\n`);
    syncPackedRefs(report.latest);
    report.action = 'fixed';
  } else {
    report.action = 'needs-fix';
  }
}

console.log(JSON.stringify(report, null, 2));
if (needsFix && !report.latest) {
  console.error('警告：无法确定最新提交 SHA（reflog 与 packed-refs 均不可用），需人工介入');
  process.exit(2);
}
if (report.action === 'fixed') {
  console.log('已自动修复 git 分支引用');
} else if (report.action === 'needs-fix') {
  console.log('检测到引用损坏，使用 --fix 自动修复');
}
process.exit(0);
