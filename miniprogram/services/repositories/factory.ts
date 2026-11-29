import { getCurrentRuntimeMode, type RuntimeMode } from '../../config/environment';
import { WxStorageAdapter, type StorageAdapter } from '../storage-service';
import { CloudCaller, type CloudCallAdapter } from '../cloud/cloud-caller';
import type { CatalogRepository, RepositoryBundle } from './contracts';
import { setAuthProfileRepository } from '../auth-service';
import { CloudCatalogRepository } from './cloud/cloud-catalog-repository';
import { CloudFavoritesRepository } from './cloud/cloud-favorites-repository';
import { CloudFeedbackRepository } from './cloud/cloud-feedback-repository';
import { CloudFollowsRepository } from './cloud/cloud-follows-repository';
import { CloudProfileRepository } from './cloud/cloud-profile-repository';
import { LocalCatalogRepository } from './local/local-catalog-repository';
import { LocalFavoritesRepository } from './local/local-favorites-repository';
import { LocalFeedbackRepository } from './local/local-feedback-repository';
import { LocalFollowsRepository } from './local/local-follows-repository';
import { LocalProfileRepository } from './local/local-profile-repository';

export interface RepositoryAdapters {
  storage?: StorageAdapter;
  clock?: () => number;
  catalog?: CatalogRepository;
  cloudCall?: CloudCallAdapter;
}

let repositories: RepositoryBundle | undefined;

export function createRepositories(
  mode: RuntimeMode,
  adapters: RepositoryAdapters = {}
): RepositoryBundle {
  if (mode === 'cloud') {
    const caller = new CloudCaller(adapters.cloudCall);
    const profile = new CloudProfileRepository(caller);
    setAuthProfileRepository(profile);
    return {
      catalog: new CloudCatalogRepository(caller),
      favorites: new CloudFavoritesRepository(caller),
      follows: new CloudFollowsRepository(caller),
      profile,
      feedback: new CloudFeedbackRepository(caller)
    };
  }

  const storage = adapters.storage ?? new WxStorageAdapter();
  const favorites = new LocalFavoritesRepository(storage, adapters.clock);
  return {
    catalog: adapters.catalog ?? new LocalCatalogRepository(storage),
    favorites,
    follows: new LocalFollowsRepository(storage),
    profile: new LocalProfileRepository(() => favorites.listFavoriteStoreIds()),
    feedback: new LocalFeedbackRepository()
  };
}

export function getRepositories(
  mode: RuntimeMode = getCurrentRuntimeMode(),
  adapters: RepositoryAdapters = {}
): RepositoryBundle {
  repositories ??= createRepositories(mode, adapters);
  return repositories;
}

export function resetRepositoriesForTests(): void {
  repositories = undefined;
}
