import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconSource = path.join(root, 'node_modules', 'lucide-static', 'icons');
const output = path.join(root, 'miniprogram', 'assets', 'icons');
const icons = [
  ['bloggers', 'users'],
  ['home', 'house'],
  ['profile', 'circle-user-round']
];

await mkdir(output, { recursive: true });

for (const [name, sourceName] of icons) {
  const source = await readFile(path.join(iconSource, `${sourceName}.svg`), 'utf8');
  for (const [suffix, color] of [
    ['', '#17324d'],
    ['-active', '#e74955']
  ]) {
    const svg = source
      .replaceAll('currentColor', color)
      .replace('<svg ', '<svg width="64" height="64" ');
    await sharp(Buffer.from(svg))
      .resize(64, 64, { fit: 'contain' })
      .png({ compressionLevel: 9 })
      .toFile(path.join(output, `${name}${suffix}.png`));
  }
}
