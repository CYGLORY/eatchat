/**
 * Sync .git/packed-refs with .git/refs/heads/* so the AGENTS.md dual-write rule holds:
 * every loose branch ref also exists in packed-refs with a full 40-char SHA, sorted by refname.
 *
 * Idempotent: prints a diff-style report and only rewrites when something is out of sync.
 * Usage: node scripts/git-sync-packed-refs.mjs [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const APPLY = process.argv.includes('--apply');
const GIT_DIR = path.join(process.cwd(), '.git');
const PACKED = path.join(GIT_DIR, 'packed-refs');
const HEADS = path.join(GIT_DIR, 'refs', 'heads');

const isSha = (s) => /^[0-9a-f]{40}$/.test(s ?? '');

function walk(dir, base = '') {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), rel));
    else out.push({ ref: `refs/heads/${rel}`, sha: fs.readFileSync(path.join(dir, e.name), 'utf8').trim() });
  }
  return out;
}

const loose = walk(HEADS);
const raw = fs.existsSync(PACKED) ? fs.readFileSync(PACKED, 'utf8') : '# pack-refs with: peeled fully-peeled sorted\n';
const lines = raw.split(/\r?\n/);

const header = lines.filter((l) => l.startsWith('#'));
const entries = new Map();
const others = [];
for (const l of lines) {
  if (!l.trim() || l.startsWith('#')) continue;
  const m = /^([0-9a-f]+)\s+(\S+)$/.exec(l.trim());
  if (!m) {
    others.push(l.trim());
    continue;
  }
  entries.set(m[2], m[1]);
}

let changed = 0;
for (const { ref, sha } of loose) {
  if (!isSha(sha)) {
    console.log(`! ${ref}: loose ref is not a full SHA (${sha}) — skipped`);
    continue;
  }
  const cur = entries.get(ref);
  if (cur === sha) {
    console.log(`= ${ref} ${sha}`);
    continue;
  }
  console.log(`${cur ? '~' : '+'} ${ref}: ${cur ?? '(missing)'} -> ${sha}`);
  entries.set(ref, sha);
  changed++;
}

if (changed === 0) {
  console.log('\npacked-refs already in sync; nothing to write.');
  process.exit(0);
}

// keep header comments, sort entries by refname with full SHAs
const body = [...entries.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([r, s]) => `${s} ${r}`);
const ensureSorted = [...others].sort();
const out = `${(header.length ? header : ['# pack-refs with: peeled fully-peeled sorted']).join('\n')}\n${body.join('\n')}\n${ensureSorted.length ? `${ensureSorted.join('\n')}\n` : ''}`;

if (!APPLY) {
  console.log('\n--- dry run; would write ---');
  console.log(out);
  console.log('re-run with --apply to write');
  process.exit(0);
}

fs.writeFileSync(PACKED, out, 'utf8');
console.log(`\nwrote ${PACKED}`);
for (const cmd of [
  ['rev-parse', 'HEAD'],
  ['rev-parse', 'refs/heads/codex/home-map-location'],
  ['status', '--short', '--branch'],
]) {
  try {
    const res = execFileSync('git', cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    console.log(`git ${cmd.join(' ')} -> ${res.trim().split('\n')[0]}`);
  } catch (e) {
    console.log(`git ${cmd.join(' ')} FAILED: ${String(e.message).split('\n')[0]}`);
  }
}
