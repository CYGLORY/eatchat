import { access, stat } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

const root = path.resolve(process.cwd(), 'miniprogram', 'assets');

describe('generated assets', () => {
  it.each([
    'bloggers.png',
    'bloggers-active.png',
    'home.png',
    'home-active.png',
    'profile.png',
    'profile-active.png'
  ])('creates a compact 64px tab icon: %s', async (filename) => {
    const file = path.join(root, 'icons', filename);
    await access(file);
    const metadata = await sharp(file).metadata();
    expect([metadata.width, metadata.height]).toEqual([64, 64]);
    expect((await stat(file)).size).toBeLessThan(12_000);
  });

  it('creates one fallback avatar for visitors', async () => {
    const avatar = await sharp(path.join(root, 'avatars', 'visitor.png')).metadata();
    expect([avatar.width, avatar.height]).toEqual([256, 256]);
  });

  it('keeps imported Bilibili avatars at rendered sizes', async () => {
    const avatar = await sharp(
      path.join(root, 'avatars', 'blogger-bilibili-1781681364.jpg')
    ).metadata();

    expect([avatar.width, avatar.height, avatar.format]).toEqual([256, 256, 'jpeg']);
  });
});
