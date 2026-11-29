import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('home map blogger marker wiring', () => {
  it('passes derived map items from the home page', async () => {
    const [page, template] = await Promise.all([
      readFile('miniprogram/pages/home/index.ts', 'utf8'),
      readFile('miniprogram/pages/home/index.wxml', 'utf8')
    ]);

    expect(page).toContain('deriveMapStoreItems(feed.stores, feed.bloggers)');
    expect(page).toContain('mapItems: [] as MapStoreItem[]');
    expect(template).toContain('items="{{mapItems}}"');
    expect(template).toContain('blogger-id="{{item.bloggerId}}"');
    expect(template).toContain('cover-path="{{item.coverPath}}"');
  });

  it('renders custom callouts and handles both callout and marker taps', async () => {
    const [component, template, styles] = await Promise.all([
      readFile('miniprogram/components/store-map/index.ts', 'utf8'),
      readFile('miniprogram/components/store-map/index.wxml', 'utf8'),
      readFile('miniprogram/components/store-map/index.wxss', 'utf8')
    ]);

    expect(template).toContain('slot="callout"');
    expect(template).toContain('marker-id="{{item.markerId}}"');
    expect(template).toContain('bindcallouttap="handleCalloutTap"');
    expect(template).toContain('binderror="handleAvatarError"');
    expect(template).toContain('+{{item.overflowCount}}');
    expect(component).toContain('createStoreMapState(');
    expect(component).toContain('markerStoreIds');
    expect(component).toContain('resolveStoreId(this.data.markerStoreIds, markerId)');
    expect(styles).toContain('text-overflow: ellipsis');
    expect(styles).toContain('border-radius: 50%');
  });
});
