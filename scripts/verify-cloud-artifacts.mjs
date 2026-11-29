import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const names = [
  'catalog',
  'favorites',
  'profile',
  'seed-dev-data',
  'database-bootstrap',
  'admin-catalog'
];

for (const name of names) {
  const artifact = resolve('cloudfunctions', name, 'index.js');
  if ((await stat(artifact)).size === 0) throw new Error(`${name} artifact is empty`);
  if ((await readFile(artifact, 'utf8')).includes('sourceMappingURL')) throw new Error(`${name} contains a source map`);
  const packageJson = JSON.parse(await readFile(resolve('cloudfunctions', name, 'package.json'), 'utf8'));
  if (!packageJson.dependencies?.['wx-server-sdk']) throw new Error(`${name} does not declare wx-server-sdk`);
}
