import type { FavoriteEntry, FavoriteStatus } from '../../../models/favorite';
import { favoriteEvents } from '../../app-events';
import type { CloudCaller } from '../../cloud/cloud-caller';
import type { FavoritesRepository } from '../contracts';

export class CloudFavoritesRepository implements FavoritesRepository {
  constructor(private readonly caller: CloudCaller) {}

  listFavoriteStoreIds(): Promise<string[]> {
    return this.listFavorites().then((entries) => entries.map((entry) => entry.storeId));
  }

  listFavorites(): Promise<FavoriteEntry[]> {
    return this.caller.call<Record<string, unknown>, FavoriteEntry[]>('favorites', { action: 'list' });
  }

  async setFavorite(storeId: string, favorite: boolean): Promise<void> {
    await this.caller.call('favorites', { action: 'set', storeId, favorite });
    favoriteEvents.emit({ storeId, favorite });
  }

  async setFavoriteStatus(storeId: string, status: FavoriteStatus): Promise<void> {
    await this.caller.call('favorites', { action: 'setStatus', storeId, status });
    favoriteEvents.emit({ storeId, favorite: true });
  }
}
