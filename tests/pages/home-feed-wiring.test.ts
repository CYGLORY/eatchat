import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('home feed wiring', () => {
  it('loads the aggregate home feed and reads/writes the first-screen cache', async () => {
    const page = await readFile('miniprogram/pages/home/index.ts', 'utf8');

    expect(page).toContain('getHomeFeed(query)');
    expect(page).toContain('writeHomeFeedCache(query, feed)');
    expect(page).toContain('readHomeFeedCache(this.currentQuery())');
    expect(page).toContain('homeFeedCacheStale(this.currentQuery())');
    expect(page).not.toContain('repositories.favorites.listFavoriteStoreIds()');
    expect(page).not.toContain('repositories.catalog.listBloggers()');
  });
});
