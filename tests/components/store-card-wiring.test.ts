import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('store card blogger context wiring', () => {
  it('passes the optional blogger ID with the store selection event', async () => {
    const component = await readFile('miniprogram/components/store-card/index.ts', 'utf8');

    expect(component).toContain("bloggerId: { type: String, value: '' }");
    expect(component).toContain('bloggerId: this.data.bloggerId');
  });

  it('renders the blogger row with avatar and emits blogger-tap without selecting the store', async () => {
    const [component, template, styles] = await Promise.all([
      readFile('miniprogram/components/store-card/index.ts', 'utf8'),
      readFile('miniprogram/components/store-card/index.wxml', 'utf8'),
      readFile('miniprogram/components/store-card/index.wxss', 'utf8')
    ]);

    expect(component).toContain("bloggerAvatarPath: { type: String, value: '' }");
    expect(component).toContain("this.triggerEvent('blogger-tap', { bloggerId: this.data.bloggerId })");
    // 头像加载失败回退占位，且切换属性时重置
    expect(component).toContain('handleBloggerAvatarError');
    expect(component).toContain('bloggerAvatarBroken');
    // 必须用 catchtap，否则会同时触发卡片根节点的 handleSelect（门店详情）
    expect(template).toContain('class="store-card__blogger" catchtap="handleBloggerTap"');
    expect(template).toContain('store-card__blogger-avatar');
    expect(template).toContain('{{bloggerName}}');
    expect(template).not.toContain('bindtap="handleBloggerTap"');
    expect(styles).toContain('.store-card__blogger {');
    expect(styles).toContain('.store-card__blogger-avatar {');
  });
});
