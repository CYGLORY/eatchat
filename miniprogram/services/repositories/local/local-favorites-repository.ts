import { FAVORITES_STORAGE_KEY } from '../../../config/constants';
import type { FavoriteEntry, FavoriteItem, FavoriteRecord, FavoriteStatus } from '../../../models/favorite';
import { favoriteEvents } from '../../app-events';
import type { StorageAdapter } from '../../storage-service';
import type { FavoritesRepository } from '../contracts';

type Clock = () => number;

/** v2 记录校验 */
function isFavoriteRecord(value: unknown): value is FavoriteRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<FavoriteRecord>;
  return (
    record.version === 2 &&
    Array.isArray(record.items) &&
    record.items.every(
      (item) =>
        Boolean(item) &&
        typeof item.storeId === 'string' &&
        item.storeId.length > 0 &&
        (item.status === 'want' || item.status === 'visited') &&
        typeof item.createdAt === 'number' &&
        Number.isFinite(item.createdAt)
    )
  );
}

/** 旧版 v1 记录（无 status），读取时迁移为 v2。 */
interface LegacyFavoriteItem {
  storeId: string;
  createdAt: number;
}

function isLegacyRecord(value: unknown): value is { version: 1; items: LegacyFavoriteItem[] } {
  if (!value || typeof value !== 'object') return false;
  const record = value as { version?: unknown; items?: unknown };
  return (
    record.version === 1 &&
    Array.isArray(record.items) &&
    record.items.every(
      (item) =>
        Boolean(item) &&
        typeof (item as LegacyFavoriteItem).storeId === 'string' &&
        (item as LegacyFavoriteItem).storeId.length > 0 &&
        typeof (item as LegacyFavoriteItem).createdAt === 'number' &&
        Number.isFinite((item as LegacyFavoriteItem).createdAt)
    )
  );
}

export class LocalFavoritesRepository implements FavoritesRepository {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly now: Clock = Date.now
  ) {}

  async listFavoriteStoreIds(): Promise<string[]> {
    return this.read().items.map((item) => item.storeId);
  }

  async listFavorites(): Promise<FavoriteEntry[]> {
    return this.read().items.map(({ storeId, status }) => ({ storeId, status }));
  }

  async setFavorite(storeId: string, favorite: boolean): Promise<void> {
    const record = this.read();
    if (favorite) {
      const existing = record.items.find((item) => item.storeId === storeId);
      const items = [
        { storeId, status: existing?.status ?? 'want', createdAt: this.now() },
        ...record.items.filter((item) => item.storeId !== storeId)
      ];
      this.write(items);
      favoriteEvents.emit({ storeId, favorite: true });
      return;
    }
    this.write(record.items.filter((item) => item.storeId !== storeId));
    favoriteEvents.emit({ storeId, favorite: false });
  }

  async setFavoriteStatus(storeId: string, status: FavoriteStatus): Promise<void> {
    const record = this.read();
    const exists = record.items.some((item) => item.storeId === storeId);
    const items = exists
      ? record.items.map((item) => (item.storeId === storeId ? { ...item, status } : item))
      : [{ storeId, status, createdAt: this.now() }, ...record.items];
    this.write(items);
    favoriteEvents.emit({ storeId, favorite: true });
  }

  private write(items: FavoriteItem[]): void {
    this.storage.set<FavoriteRecord>(FAVORITES_STORAGE_KEY, { version: 2, items });
  }

  private read(): FavoriteRecord {
    const value = this.storage.get<unknown>(FAVORITES_STORAGE_KEY);
    if (value === undefined) {
      return { version: 2, items: [] };
    }
    if (isLegacyRecord(value)) {
      const migrated: FavoriteRecord = {
        version: 2,
        items: value.items.map((item) => ({ storeId: item.storeId, status: 'want', createdAt: item.createdAt }))
      };
      this.storage.set<FavoriteRecord>(FAVORITES_STORAGE_KEY, migrated);
      return migrated;
    }
    if (!isFavoriteRecord(value)) {
      this.storage.remove(FAVORITES_STORAGE_KEY);
      return { version: 2, items: [] };
    }
    return {
      version: 2,
      items: value.items.map((item) => ({ ...item }))
    };
  }
}
