import { BLOGGERS } from '../../../miniprogram/data/bloggers';
import { STORES } from '../../../miniprogram/data/stores';
import {
  toStoredBloggerDocument,
  toStoredStoreDocument,
  type StoredBloggerDocument,
  type StoredStoreDocument
} from '../../shared/catalog-documents';

export const SEED_STORES: readonly StoredStoreDocument[] = STORES.map(toStoredStoreDocument);
export const SEED_BLOGGERS: readonly StoredBloggerDocument[] = BLOGGERS.map(toStoredBloggerDocument);
