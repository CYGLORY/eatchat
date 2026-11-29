import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('store detail wiring', () => {
  it('loads the current blogger video and uses its cover', async () => {
    const [page, template] = await Promise.all([
      readFile('miniprogram/pages/store-detail/index.ts', 'utf8'),
      readFile('miniprogram/pages/store-detail/index.wxml', 'utf8')
    ]);

    expect(page).toContain('options.bloggerId');
    expect(page).toContain('getStoreDetail(this.storeId)');
    expect(page).toContain('videos.filter((video) => video.bloggerId === this.bloggerId)');
    expect(template).toContain('storeCoverPath');
  });

  it('renders the redesigned tabs and embedded actions inside the shop card', async () => {
    const [template, styles] = await Promise.all([
      readFile('miniprogram/pages/store-detail/index.wxml', 'utf8'),
      readFile('miniprogram/pages/store-detail/index.wxss', 'utf8')
    ]);

    expect(template).toContain('>店铺<');
    // 简介、总结、评论暂未开放，先隐藏
    expect(template).not.toContain('>简介<');
    expect(template).not.toContain('>总结<');
    expect(template).not.toContain('>评论<');
    expect(template).toContain('handleTabChange');
    expect(template).toContain('wx:for="{{shopCards}}"');
    expect(template).toContain('handleShopLocate');
    expect(template).toContain('handleShopWant');
    expect(template).toContain('detail__shop-actions');
    expect(template).toContain('detail__shop-want');
    expect(template).not.toContain('detail__bottom-bar');
    expect(styles).toContain('.detail__shop-actions {');
  });

  it('restores the 都来过 entry with avatar preview and overflow count', async () => {
    const [template, styles] = await Promise.all([
      readFile('miniprogram/pages/store-detail/index.wxml', 'utf8'),
      readFile('miniprogram/pages/store-detail/index.wxss', 'utf8')
    ]);

    expect(template).toContain('>都来过<');
    // 整个入口以「有其他博主」为前提，没有其他博主时整块隐藏，不出现空抽屉入口
    expect(template).toContain('wx:if="{{otherBloggerCards.length}}"');
    expect(template).toContain('wx:for="{{otherBloggerPreview}}"');
    expect(template).toContain('handleOpenBloggerSheet');
    expect(template).toContain('otherBloggerOverflowCount');
    expect(template).toContain('handleBloggerAvatarError');
    expect(styles).toContain('.detail__visitors {');
    expect(styles).toContain('.detail__visitor-overflow {');
  });

  it('renders the blogger drawer with cover, name, followers, regions and video title', async () => {
    const [template, styles] = await Promise.all([
      readFile('miniprogram/pages/store-detail/index.wxml', 'utf8'),
      readFile('miniprogram/pages/store-detail/index.wxss', 'utf8')
    ]);

    // 抽屉挂在与 feedback-sheet 同一层，由 showBloggerSheet 控制
    expect(template).toContain('wx:if="{{showBloggerSheet}}"');
    expect(template).toContain('wx:for="{{otherBloggerCards}}"');
    expect(template).toContain('item.followerLabel');
    expect(template).toContain('item.regionsLabel');
    expect(template).toContain('item.titleLabel');
    expect(template).toContain('handleSheetCoverError');
    // 遮罩绑定关闭、面板用 catchtap 阻止冒泡（与 feedback-sheet 同一模式）
    expect(template).toContain('class="detail__blogger-mask" bindtap="handleCloseBloggerSheet"');
    expect(template).toContain('class="detail__blogger-panel" catchtap="handleSheetTap"');
    expect(styles).toContain('.detail__blogger-sheet {');
    expect(styles).toContain('.detail__blogger-panel {');
    expect(styles).toContain('.detail__blogger-mask {');
  });

  it('navigates to the same store under the tapped blogger context', async () => {
    const [page, template] = await Promise.all([
      readFile('miniprogram/pages/store-detail/index.ts', 'utf8'),
      readFile('miniprogram/pages/store-detail/index.wxml', 'utf8')
    ]);

    // 打开抽屉前先挡掉空数据，避免渲染空抽屉
    expect(page).toContain('if (this.data.otherBloggerCards.length === 0) return;');
    expect(page).toContain('handleCloseBloggerSheet');
    expect(page).toContain('handleSheetTap');
    // 跳转契约：同一门店 + 被点击博主的上下文
    expect(template).toContain('data-blogger-id="{{item.bloggerId}}"');
    expect(page).toContain('&bloggerId=');
    expect(page).toContain('encodeURIComponent(this.storeId)');
    expect(page).toContain('encodeURIComponent(bloggerId)');
    // 跳转前收起抽屉
    expect(page).toContain('this.setData({ showBloggerSheet: false });');
  });
});
