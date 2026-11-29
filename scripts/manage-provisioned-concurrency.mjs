#!/usr/bin/env node
/**
 * 云开发「预置并发」巡检与管理脚本草案
 *
 * 环境：cloudbase-d8g56garxf565ee8a（上海 ap-shanghai）
 *
 * 背景：CloudBase 计费项「预置并发闲置量」= 预置并发实例未使用时的闲置计费，
 *       单价 0.00005471 元/GBs（资源点 0.05471）。
 *       费用 = 闲置实例数 × 配置内存 × 闲置时长 × 单价。
 *
 * 重要边界（2026-08-31 实测确认）：
 *   1. 本脚本通过 `tcb fn get/set/delete-provisioned-concurrency` 管理的是
 *      「函数版本级」预置并发，仅作用于**已发布版本**（$LATEST 不支持）。
 *   2. 2026-08-31 实测：本环境 8 个函数所有版本均无预置并发配置
 *      （均返回 "List data is empty"）。因此若账单仍出现「预置并发闲置量」，
 *      其来源应为 CloudBase 控制台的「常驻云函数」/ 环境级预置能力，
 *      该配置**不在本 CLI 覆盖范围内，必须在控制台关闭**：
 *        云开发控制台 → 云函数 → 预置管理（或环境设置 → 常驻云函数）
 *   3. SCF OpenAPI 等价接口（需 tccli，适合程序化集成）：
 *        GetProvisionedConcurrencyConfig / PutProvisionedConcurrencyConfig
 *        / DeleteProvisionedConcurrencyConfig（Version=2018-04-16）
 *
 * 安全护栏（遵循 AGENTS.md 云端写入需授权）：
 *   - 查询类命令默认真实执行（只读无害）。
 *   - 写入类（set/delete）默认 dry-run，仅打印命令；
 *     必须同时传 --apply 与 --confirm <函数名> 才会真正执行。
 *   - 函数名走白名单、版本号与并发数走正则校验，防止 shell 注入。
 *
 * 用法：
 *   node scripts/manage-provisioned-concurrency.mjs list
 *   node scripts/manage-provisioned-concurrency.mjs versions <fn>
 *   node scripts/manage-provisioned-concurrency.mjs set <fn> <version> <num> --apply --confirm <fn>
 *   node scripts/manage-provisioned-concurrency.mjs delete <fn> <version> --apply --confirm <fn>
 */

import { spawn } from 'node:child_process';

const ENV_ID = 'cloudbase-d8g56garxf565ee8a';

/** 本环境云函数白名单（来源：tcb fn list，8 个） */
const FUNCTIONS = [
  'catalog',
  'admin-catalog',
  'favorites',
  'profile',
  'database-bootstrap',
  'seed-dev-data',
  'admin-storage',
  'baidu-maps-proxy'
];

const VERSION_RE = /^\d+$/;
const NUM_RE = /^\d+$/;

function parseArgs(argv) {
  const positional = [];
  const flags = new Set();
  const values = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--apply') {
      flags.add('apply');
    } else if (token === '--confirm') {
      values.confirm = argv[i + 1] ?? '';
      i += 1;
    } else if (token.startsWith('--')) {
      flags.add(token.replace(/^--/, ''));
    } else {
      positional.push(token);
    }
  }
  return { positional, flags, values };
}

function runTcb(args) {
  return new Promise((resolve) => {
    const child = spawn('tcb', args, {
      stdio: ['inherit', 'pipe', 'pipe'],
      shell: true,
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.on('error', (error) => resolve({ code: -1, stdout, stderr: String(error) }));
  });
}

function assertFunctionName(name) {
  if (!FUNCTIONS.includes(name)) {
    throw new Error(
      `未知函数名 "${name}"，允许值：${FUNCTIONS.join(', ')}（同步更新本脚本白名单）`
    );
  }
}

function assertVersion(version) {
  if (!VERSION_RE.test(version)) {
    throw new Error(`版本号必须是已发布的数字版本（$LATEST 不支持预置并发），收到 "${version}"`);
  }
}

function assertNumber(value) {
  if (!NUM_RE.test(value)) {
    throw new Error(`预置并发数必须是非负整数，收到 "${value}"`);
  }
}

async function listAll() {
  console.log(`巡检环境 ${ENV_ID} 下 ${FUNCTIONS.length} 个函数的预置并发配置\n`);
  const withConfig = [];
  for (const fn of FUNCTIONS) {
    const result = await runTcb([
      'fn',
      'get-provisioned-concurrency',
      fn,
      '-e',
      ENV_ID
    ]);
    const output = `${result.stdout}${result.stderr}`;
    const empty = output.includes('List data is empty');
    if (empty) {
      console.log(`  ${fn.padEnd(20)} 无预置并发配置`);
    } else {
      console.log(`  ${fn.padEnd(20)} >>> 存在配置或需人工确认`);
      console.log(
        output
          .split('\n')
          .filter((line) => line.includes('│'))
          .map((line) => `      ${line.trim()}`)
          .join('\n')
      );
      withConfig.push(fn);
    }
  }
  console.log('');
  if (withConfig.length === 0) {
    console.log('结论：全部函数（含所有已发布版本）均无函数版本级预置并发配置。');
    console.log('若账单仍出现「预置并发闲置量」，其来源为控制台的常驻云函数 / 环境级预置，');
    console.log('请到：云开发控制台 → 云函数 → 预置管理 关闭（本 CLI 无法管理该项）。');
  } else {
    console.log(`以下函数存在预置并发配置：${withConfig.join(', ')}`);
    console.log('如需取消，执行：node scripts/manage-provisioned-concurrency.mjs delete <fn> <version> --apply --confirm <fn>');
  }
}

async function listVersions(fn) {
  assertFunctionName(fn);
  const result = await runTcb(['fn', 'list-function-versions', fn, '-e', ENV_ID]);
  process.stdout.write(result.stdout || result.stderr);
}

async function mutate(action, fn, version, num, { apply, confirm }) {
  assertFunctionName(fn);
  assertVersion(version);
  if (action === 'set') assertNumber(num);

  const args =
    action === 'set'
      ? ['fn', 'set-provisioned-concurrency', fn, version, num, '-e', ENV_ID]
      : ['fn', 'delete-provisioned-concurrency', fn, version, '-e', ENV_ID];

  const readable = `tcb ${args.join(' ')}`;

  if (!apply || confirm !== fn) {
    console.log('[dry-run] 未执行任何云端变更。');
    console.log(`  将执行：${readable}`);
    console.log('');
    console.log('确认无误后追加参数执行：');
    console.log(`  node scripts/manage-provisioned-concurrency.mjs ${action} ${fn} ${version}${action === 'set' ? ` ${num}` : ''} --apply --confirm ${fn}`);
    return;
  }

  console.log(`[apply] ${readable}`);
  const result = await runTcb(args);
  process.stdout.write(result.stdout || result.stderr);
  if (result.code === 0) {
    console.log('\n完成。建议次日复查账单「预置并发闲置量」是否已归零。');
  }
}

async function main() {
  const { positional, flags, values } = parseArgs(process.argv.slice(2));
  const command = positional[0] ?? 'list';
  const apply = flags.has('apply');

  switch (command) {
    case 'list':
      await listAll();
      break;
    case 'versions':
      await listVersions(positional[1] ?? '');
      break;
    case 'set':
      await mutate('set', positional[1] ?? '', positional[2] ?? '', positional[3] ?? '', {
        apply,
        confirm: values.confirm
      });
      break;
    case 'delete':
      await mutate('delete', positional[1] ?? '', positional[2] ?? '', '', {
        apply,
        confirm: values.confirm
      });
      break;
    default:
      console.log(`未知命令 "${command}"。可用：list | versions <fn> | set <fn> <version> <num> | delete <fn> <version>`);
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`错误：${error.message}`);
  process.exitCode = 1;
});
