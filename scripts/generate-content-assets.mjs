import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const avatarDir = path.join(root, 'miniprogram', 'assets', 'avatars');
await mkdir(avatarDir, { recursive: true });

const avatars = [
  ['visitor', '#fff1a8', '#e74955', '#e8aa88']
];

for (const [name, background, hair, skin] of avatars) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <rect width="256" height="256" rx="128" fill="${background}"/>
    <circle cx="128" cy="116" r="62" fill="${skin}"/>
    <path d="M66 115 Q63 35 128 39 Q203 39 190 125 Q164 84 98 82 Q84 104 66 115Z" fill="${hair}"/>
    <circle cx="105" cy="121" r="5" fill="#17201b"/><circle cx="151" cy="121" r="5" fill="#17201b"/>
    <path d="M105 151 Q128 170 151 151" fill="none" stroke="#7f403b" stroke-width="6" stroke-linecap="round"/>
    <path d="M45 256 Q55 184 128 180 Q201 184 211 256Z" fill="${hair}" opacity=".9"/>
  </svg>`;
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(path.join(avatarDir, `${name}.png`));
}
