import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('home store card blogger link wiring', () => {
  it('passes the blogger avatar to the card and navigates to the blogger page on blogger-tap', async () => {
    const [page, homeTemplate, bloggerDetailTemplate] = await Promise.all([
      readFile('miniprogram/pages/home/index.ts', 'utf8'),
      readFile('miniprogram/pages/home/index.wxml', 'utf8'),
      readFile('miniprogram/pages/blogger-detail/index.wxml', 'utf8')
    ]);

    expect(homeTemplate).toContain('blogger-avatar-path="{{item.bloggerAvatarPath}}"');
    expect(homeTemplate).toContain('bind:blogger-tap="handleBloggerTap"');
    // 卡片其他区域仍走门店详情
    expect(homeTemplate).toContain('bind:select="handleStoreSelect"');
    expect(page).toContain('handleBloggerTap(event: WechatMiniprogram.CustomEvent<{ bloggerId: string }>)');
    expect(page).toContain('url: `/pages/blogger-detail/index?id=${encodeURIComponent(bloggerId)}`');
    // 博主详情页内的卡片不再重复显示当前博主名（该页已代表这个博主）
    expect(bloggerDetailTemplate).not.toContain('blogger-name=');
  });
});
