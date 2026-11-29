import { describe, expect, it } from 'vitest';
import { handleAdminCatalog } from './handler';
import { createAdminDataSource, type AdminDatabase, type ImageReferenceMap } from './admin-data-source';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { hashOpenId } from '../../shared/identity';
import {
  toStoredBloggerDocument,
  toStoredStoreDocument,
  toStoredVisitVideoDocument
} from '../../shared/catalog-documents';
import type { Blogger } from '../../../miniprogram/models/blogger';
import type { Store } from '../../../miniprogram/models/store';
import type { VisitVideo } from '../../../miniprogram/models/visit-video';

const openId = 'delete-test-openid';
const adminId = hashOpenId(openId);
const storeId = 'store-1';
const bloggerId = 'blogger-1';
const videoBvid = 'BV1xx411c7mD';
const videoId = `video-bilibili-${videoBvid}`;

const adminDoc = { _id: adminId, role: 'super_admin', status: 'enabled', createdByAdminId: 'admin-0001', createdAt: 1, updatedAt: 2 };
const envDoc = { _id: 'environment', kind: 'production', schemaVersion: 3, updatedAt: 2 };
const storeDoc = toStoredStoreDocument({
  id: storeId, name: '门店', category: '火锅', averagePriceCents: 100, cityName: '成都', address: '春熙路',
  latitude: 0, longitude: 0, coordinateSystem: 'gcj02', imagePath: 'p', bloggerIds: [], tags: [], isLocalSpecialty: false,
  dataSource: 'src', status: 'published', revision: 1, createdAt: 1, updatedAt: 2
} as Store);
const bloggerDoc = toStoredBloggerDocument({
  id: bloggerId, name: '博主', bio: '', avatarPath: 'p', followerLabel: '', platform: 'bilibili', platformAccountId: '123',
  platformUrl: 'https://space.bilibili.com/123', followerCount: 0, followerCountUpdatedAt: 1, regions: [],
  storeIds: [], status: 'published', revision: 1, createdAt: 1, updatedAt: 2
} as Blogger);
const videoDoc = toStoredVisitVideoDocument({
  id: videoId, bvid: videoBvid, platform: 'bilibili', coverPath: 'p', sourceUrl: `https://www.bilibili.com/video/${videoBvid}`, title: '探店', viewCount: 0, publishedAt: 1,
  bloggerId: 'b', storeIds: ['s'], status: 'published', revision: 1, createdAt: 1, updatedAt: 2
} as VisitVideo);

const okGet = (data: unknown) => ({ errMsg: 'document.get:ok', data });
const okList = (data: unknown[]) => ({ errMsg: 'collection.get:ok', data });
const okCount = (total: number) => ({ errMsg: 'collection.count:ok', total });
const okSet = (id: string) => ({ errMsg: 'document.set:ok', _id: id, stats: { created: 1, updated: 0 } });
const okRemove = () => ({ errMsg: 'document.remove:ok', stats: { removed: 1 } });

function makeDb(): AdminDatabase {
  const collection = (name: string) => ({
    doc: (id: string) => ({
      get: () => {
        if (name === 'admins') return Promise.resolve(okGet(id === adminId ? adminDoc : undefined));
        if (name === 'system_meta') return Promise.resolve(okGet(id === 'environment' ? envDoc : undefined));
        if (name === 'audit_logs') return Promise.resolve(okGet(undefined));
        if (name === 'stores') return Promise.resolve(okGet(id === storeId ? storeDoc : undefined));
        if (name === 'bloggers') return Promise.resolve(okGet(id === bloggerId ? bloggerDoc : undefined));
        if (name === 'visit_videos') return Promise.resolve(okGet(id === videoId ? videoDoc : undefined));
        return Promise.resolve(okGet(undefined));
      },
      set: () => Promise.resolve(okSet(id)),
      remove: () => Promise.resolve(okRemove())
    }),
    where: () => ({
      orderBy: () => ({ skip: () => ({ limit: () => ({ get: () => Promise.resolve(okList([])) }) }) }),
      limit: () => ({ get: () => Promise.resolve(okList([])) }),
      count: () => Promise.resolve(okCount(0))
    })
  });
  return {
    collection,
    command: { all: (values: readonly unknown[]) => ({ all: values }) },
    runTransaction: <T>(work: (transaction: { collection: typeof collection }) => Promise<T>): Promise<T> => work({ collection })
  } as unknown as AdminDatabase;
}

function makeSource(): ReturnType<typeof createAdminDataSource> {
  return createAdminDataSource(makeDb(), createCollectionNamespace('production'));
}

const context = { openId, requestId: 'request-delete' };
const environment = { APP_ENV_KIND: 'production' };

describe('admin-data-source delete through the real adapter', () => {
  it('deleteStore removes a store and writes the audit without requiring _id in the remove result', async () => {
    const result = await handleAdminCatalog(
      { action: 'deleteStore', id: storeId, confirmedProduction: true, expectedRevision: 1, operationId: 'op-store' },
      context,
      makeSource(),
      environment
    );
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ deletedId: storeId });
  });

  it('deleteBlogger removes a blogger', async () => {
    const result = await handleAdminCatalog(
      { action: 'deleteBlogger', id: bloggerId, confirmedProduction: true, expectedRevision: 1, operationId: 'op-blogger' },
      context,
      makeSource(),
      environment
    );
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ deletedId: bloggerId });
  });

  it('deleteVisitVideo removes a video', async () => {
    const result = await handleAdminCatalog(
      { action: 'deleteVisitVideo', id: videoId, confirmedProduction: true, expectedRevision: 1, operationId: 'op-video' },
      context,
      makeSource(),
      environment
    );
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ deletedId: videoId });
  });
});

describe('admin-data-source findImageReferences', () => {
  it('matches references by UID and bvid when stored paths no longer equal listed file IDs', async () => {
    const legacyAvatar = 'cloud://old-env.old-bucket/eat-what/bloggers/blogger-bilibili-123.jpg';
    const listedAvatar = 'cloud://env-new.bucket-new/eat-what/bloggers/blogger-bilibili-123.jpg';
    const legacyCover = 'cloud://old-env.old-bucket/eat-what/videos/video-bilibili-BV1xx411c7mD.jpg';
    const listedCover = 'cloud://env-new.bucket-new/eat-what/videos/video-bilibili-BV1xx411c7mD.jpg';
    const bloggerRaw = { _id: bloggerId, name: '博主', platformAccountId: '123', avatarPath: legacyAvatar };
    const videoRaw = { _id: videoId, bvid: videoBvid, title: '探店', coverPath: legacyCover };
    const db = {
      collection: (name: string) => ({
        doc: (id: string) => ({
          get: () => {
            if (name === 'admins') return Promise.resolve(okGet(id === adminId ? adminDoc : undefined));
            if (name === 'system_meta') return Promise.resolve(okGet(id === 'environment' ? envDoc : undefined));
            return Promise.resolve(okGet(undefined));
          },
          set: () => Promise.resolve(okSet(id)),
          remove: () => Promise.resolve(okRemove())
        }),
        limit: () => ({
          get: () => {
            if (name === 'bloggers') return Promise.resolve(okList([bloggerRaw]));
            if (name === 'visit_videos') return Promise.resolve(okList([videoRaw]));
            return Promise.resolve(okList([]));
          }
        }),
        where: () => ({
          limit: () => ({ get: () => Promise.resolve(okList([])) }),
          count: () => Promise.resolve(okCount(0)),
          orderBy: () => ({ skip: () => ({ limit: () => ({ get: () => Promise.resolve(okList([])) }) }) })
        })
      })
    };
    const source = createAdminDataSource(db as unknown as AdminDatabase, createCollectionNamespace('production'));
    const result = await handleAdminCatalog(
      { action: 'findImageReferences', fileIds: [listedAvatar, listedCover] },
      context,
      source,
      environment
    );
    expect(result.ok).toBe(true);
    const map = result.data as ImageReferenceMap;
    expect(map[listedAvatar].bloggers.map((b) => b.id)).toEqual([bloggerId]);
    expect(map[listedCover].videos.map((v) => v.bvid)).toEqual([videoBvid]);
    expect(map[listedCover].stores).toEqual([]);
  });
});
