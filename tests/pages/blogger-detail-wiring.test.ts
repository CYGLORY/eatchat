import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('blogger detail visit video wiring', () => {
  it('removes the standalone visit video module while preserving cover-aware store cards', async () => {
    const [page, template, styles] = await Promise.all([
      readFile('miniprogram/pages/blogger-detail/index.ts', 'utf8'),
      readFile('miniprogram/pages/blogger-detail/index.wxml', 'utf8'),
      readFile('miniprogram/pages/blogger-detail/index.wxss', 'utf8')
    ]);

    expect(page).toContain('getBloggerDetail(this.bloggerId)');
    expect(page).toContain('buildBloggerStoreCards(blogger, videos, stores, favoriteStoreIds)');
    expect(template).toContain('cover-path="{{item.coverPath}}"');
    expect(template).toContain('blogger-id="{{blogger.id}}"');
    expect(template).not.toContain('探店视频');
    expect(template).not.toContain('handleVideoCoverTap');
    expect(page).not.toContain('handleCopyBvid');
    expect(page).not.toContain('handleVideoCoverTap');
    expect(styles).not.toContain('.blogger-detail__video-list');
  });
});
