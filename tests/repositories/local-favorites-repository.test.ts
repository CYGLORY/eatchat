import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FAVORITES_STORAGE_KEY } from '../../miniprogram/config/constants';
import { LocalFavoritesRepository } from '../../miniprogram/services/repositories/local/local-favorites-repository';
import type { StorageAdapter } from '../../miniprogram/services/storage-service';

class MemoryStorage implements StorageAdapter {
  readonly values = new Map<string, unknown>();
  readonly removed: string[] = [];

  get<T>(key: string): T | undefined {
    return this.values.get(key) as T | undefined;
  }

  set<T>(key: string, value: T): void {
    this.values.set(key, value);
  }

  remove(key: string): void {
    this.removed.push(key);
    this.values.delete(key);
  }
}

describe('LocalFavoritesRepository', () => {
  let storage: MemoryStorage;
  let now: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    storage = new MemoryStorage();
    now = vi.fn(() => 1_700_000_000_000);
  });

  it('stores a versioned favorite record', async () => {
    const repository = new LocalFavoritesRepository(storage, now);
    await repository.setFavorite('store-guangzhou-noodles', true);
    expect(storage.get(FAVORITES_STORAGE_KEY)).toEqual({
      version: 2,
      items: [{ storeId: 'store-guangzhou-noodles', status: 'want', createdAt: 1_700_000_000_000 }]
    });
  });

  it('keeps favorites unique and orders the newest first', async () => {
    now.mockReturnValueOnce(100).mockReturnValueOnce(200).mockReturnValueOnce(300);
    const repository = new LocalFavoritesRepository(storage, now);
    await repository.setFavorite('store-a', true);
    await repository.setFavorite('store-b', true);
    await repository.setFavorite('store-a', true);
    expect(await repository.listFavoriteStoreIds()).toEqual(['store-a', 'store-b']);
  });

  it('survives repository recreation and supports cancellation', async () => {
    await new LocalFavoritesRepository(storage, now).setFavorite('store-a', true);
    const repository = new LocalFavoritesRepository(storage, now);
    expect(await repository.listFavoriteStoreIds()).toEqual(['store-a']);
    await repository.setFavorite('store-a', false);
    expect(await repository.listFavoriteStoreIds()).toEqual([]);
  });

  it('removes only malformed favorite storage', async () => {
    storage.values.set(FAVORITES_STORAGE_KEY, { version: 2, items: 'broken' });
    storage.values.set('device:city', '广州');
    const repository = new LocalFavoritesRepository(storage, now);
    expect(await repository.listFavoriteStoreIds()).toEqual([]);
    expect(storage.removed).toEqual([FAVORITES_STORAGE_KEY]);
    expect(storage.get('device:city')).toBe('广州');
  });

  it('migrates v1 records to v2 with want status', async () => {
    storage.values.set(FAVORITES_STORAGE_KEY, {
      version: 1,
      items: [{ storeId: 'store-a', createdAt: 5 }]
    });
    const repository = new LocalFavoritesRepository(storage, now);
    expect(await repository.listFavorites()).toEqual([{ storeId: 'store-a', status: 'want' }]);
    expect(storage.get(FAVORITES_STORAGE_KEY)).toEqual({
      version: 2,
      items: [{ storeId: 'store-a', status: 'want', createdAt: 5 }]
    });
  });

  it('updates favorite status (want / visited)', async () => {
    const repository = new LocalFavoritesRepository(storage, now);
    await repository.setFavoriteStatus('store-a', 'visited');
    expect(await repository.listFavorites()).toEqual([{ storeId: 'store-a', status: 'visited' }]);
    await repository.setFavoriteStatus('store-a', 'want');
    expect(await repository.listFavorites()).toEqual([{ storeId: 'store-a', status: 'want' }]);
  });
});
