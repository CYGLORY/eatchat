import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const names = [
  'catalog',
  'favorites',
  'follows',
  'profile',
  'seed-dev-data',
  'database-bootstrap',
  'admin-catalog',
  'feedback'
];
for (const name of names) {
  const entry = resolve('cloudfunctions', name, 'src', 'index.ts');
  const packageFile = resolve('cloudfunctions', name, 'package.json');
  await Promise.all([access(entry), access(packageFile)]);
  await build({ entryPoints: [entry], outfile: resolve('cloudfunctions', name, 'index.js'), bundle: true, platform: 'node', target: 'node18', format: 'cjs', sourcemap: false, external: ['wx-server-sdk', '@aws-sdk/client-s3'], logLevel: 'warning' });
}
