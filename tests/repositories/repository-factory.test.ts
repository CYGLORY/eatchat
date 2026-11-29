import { afterEach, describe, expect, it } from 'vitest';
import {
  createRepositories,
  getRepositories,
  resetRepositoriesForTests
} from '../../miniprogram/services/repositories/factory';
import type { StorageAdapter } from '../../miniprogram/services/storage-service';

const memoryStorage: StorageAdapter = {
  get: () => undefined,
  set: () => undefined,
  remove: () => undefined
};

describe('repository factory', () => {
  afterEach(() => resetRepositoriesForTests());

  it('creates a complete local repository bundle', async () => {
    const repositories = createRepositories('local', { storage: memoryStorage });
    expect((await repositories.catalog.listStores()).length).toBeGreaterThan(0);
    expect(await repositories.favorites.listFavoriteStoreIds()).toEqual([]);
    expect(await repositories.profile.getVisitorProfile()).toMatchObject({
      id: 'local-visitor',
      authenticated: false
    });
  });

  it('returns typed unavailable repositories for cloud before deployment', async () => {
    const repositories = createRepositories('cloud');
    await expect(repositories.catalog.listStores()).rejects.toMatchObject({
      code: 'UNAVAILABLE'
    });
  });

  it('memoizes and resets the page-facing repository bundle', () => {
    const first = getRepositories('local', { storage: memoryStorage });
    const second = getRepositories('local', { storage: memoryStorage });
    expect(second).toBe(first);
    resetRepositoriesForTests();
    expect(getRepositories('local', { storage: memoryStorage })).not.toBe(first);
  });
});
