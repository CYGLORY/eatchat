import { describe, expect, it } from 'vitest';
import {
  DATABASE_SCHEMA,
  SCHEMA_VERSION
} from '../../cloudfunctions/shared/database-schema';
import {
  buildStoreSearchText,
  parseBloggerDocument,
  parseVisitVideoDocument,
  parseStoreDocument,
  toStoredBloggerDocument,
  toStoredStoreDocument,
  toStoredVisitVideoDocument
} from '../../cloudfunctions/shared/catalog-documents';
import { parseAuditDocument } from '../../cloudfunctions/shared/audit-documents';
import {
  parseMigratableSystemEnvironmentMeta,
  parseSystemEnvironmentMeta
} from '../../cloudfunctions/shared/system-documents';
import { STORES } from '../../miniprogram/data/stores';
import { BLOGGERS } from '../../miniprogram/data/bloggers';
import type { VisitVideo } from '../../miniprogram/models/visit-video';

const visitVideo: VisitVideo = {
  id: 'video-bilibili-BV1F93i6AETB',
  platform: 'bilibili',
  bvid: 'BV1F93i6AETB',
  sourceUrl: 'https://www.bilibili.com/video/BV1F93i6AETB',
  coverPath: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
  title: '沈阳最大的自助大盒饭，16块随便吃，味道怎么样？——富龙快餐店',
  viewCount: 591624,
  publishedAt: 1_749_114_559_000,
  bloggerId: 'blogger-bilibili-1781681364',
  storeIds: ['store-xiamen-asan-dapaidang-yueyangxili'],
  status: 'draft',
  revision: 1,
  createdAt: 1,
  updatedAt: 1
};

describe('database schema', () => {
  it('defines schema v3 collections and index manifests', () => {
    expect(SCHEMA_VERSION).toBe(3);
    expect(DATABASE_SCHEMA.collections.map((item) => item.name)).toEqual([
      'stores',
      'bloggers',
      'favorites',
      'users',
      'admins',
      'audit_logs',
      'system_meta',
      'visit_videos',
      'images',
      'store_feedback',
      'followers'
    ]);
    expect(DATABASE_SCHEMA.indexes).toContainEqual({
      collection: 'stores',
      name: 'status_city_updated',
      fields: [
        ['status', 'asc'],
        ['cityName', 'asc'],
        ['updatedAt', 'desc']
      ]
    });
    expect(DATABASE_SCHEMA.indexes).toContainEqual({
      collection: 'visit_videos',
      name: 'status_updated',
      fields: [['status', 'asc'], ['updatedAt', 'desc']]
    });
    expect(DATABASE_SCHEMA.indexes).toContainEqual({
      collection: 'visit_videos',
      name: 'blogger_status_updated',
      fields: [['bloggerId', 'asc'], ['status', 'asc'], ['updatedAt', 'desc']]
    });
  });

  it('builds normalized search text and rejects malformed documents', () => {
    expect(buildStoreSearchText({
      name: ' 鲁老大 ',
      category: '牦牛大骨汤',
      cityName: '西宁市',
      address: '西海路51号',
      tags: ['青海风味']
    })).toBe('鲁老大 牦牛大骨汤 西宁市 西海路51号 青海风味');
    expect(() => parseStoreDocument({ _id: 'bad', name: '缺字段' })).toThrow();
  });

  it('converts local catalog entities into complete schema v3 documents', () => {
    const store = STORES[0];
    const blogger = BLOGGERS[0];
    const { id: storeId, ...storeFields } = store;
    const { id: bloggerId, ...bloggerFields } = blogger;

    expect(toStoredStoreDocument(store)).toEqual({
      _id: storeId,
      ...storeFields,
      searchText: buildStoreSearchText(store)
    });
    expect(toStoredBloggerDocument(blogger)).toEqual({
      _id: bloggerId,
      ...bloggerFields,
      searchText: [blogger.name, blogger.bio, ...blogger.regions].filter(Boolean).join(' ')
    });
  });

  it('accepts only the current schema version in environment metadata', () => {
    const validMeta = {
      _id: 'environment',
      kind: 'test',
      schemaVersion: SCHEMA_VERSION,
      updatedAt: 1_720_000_000_000
    };

    expect(parseSystemEnvironmentMeta(validMeta)).toEqual(validMeta);
    expect(() => parseSystemEnvironmentMeta({ ...validMeta, schemaVersion: 1 })).toThrow();
    expect(() => parseSystemEnvironmentMeta({ ...validMeta, schemaVersion: 2 })).toThrow();
  });

  it('keeps strict runtime metadata while allowing the v2 migration source', () => {
    const v2 = { _id: 'environment', kind: 'production', schemaVersion: 2, updatedAt: 1 };

    expect(() => parseSystemEnvironmentMeta(v2)).toThrow();
    expect(parseMigratableSystemEnvironmentMeta(v2)).toEqual(v2);
    expect(() => parseMigratableSystemEnvironmentMeta({ ...v2, schemaVersion: 1 })).toThrow();
  });

  it('stores visit video relations without replacing one BVID with another', () => {
    const stored = toStoredVisitVideoDocument(visitVideo);

    expect(stored).toMatchObject({
      _id: visitVideo.id,
      bvid: visitVideo.bvid,
      title: visitVideo.title,
      viewCount: visitVideo.viewCount,
      publishedAt: visitVideo.publishedAt,
      bloggerId: visitVideo.bloggerId,
      storeIds: visitVideo.storeIds
    });
    expect(stored).not.toHaveProperty('id');
    expect(() => parseVisitVideoDocument({
      ...stored,
      storeIds: ['store-1', 'store-1']
    })).toThrow();
    expect(() => parseVisitVideoDocument({
      ...stored,
      sourceUrl: 'https://www.bilibili.com/video/BV1LrKP6pEMT'
    })).toThrow();
    expect(() => parseVisitVideoDocument({
      ...stored,
      _id: 'video-bilibili-BV1LrKP6pEMT'
    })).toThrow();
  });

  it('reads legacy visit videos and requires complete source metadata when present', () => {
    const stored = toStoredVisitVideoDocument(visitVideo);
    const { title, viewCount, publishedAt, ...legacy } = stored;

    expect(parseVisitVideoDocument(legacy)).not.toHaveProperty('title');
    expect(parseVisitVideoDocument({ ...legacy, title, viewCount, publishedAt })).toMatchObject({
      title,
      viewCount,
      publishedAt
    });
    expect(() => parseVisitVideoDocument({ ...legacy, title })).toThrow();
    expect(() => parseVisitVideoDocument({ ...legacy, title, viewCount: -1, publishedAt })).toThrow();
    expect(() => parseVisitVideoDocument({ ...legacy, title: '', viewCount, publishedAt })).toThrow();
    expect(() => parseVisitVideoDocument({ ...legacy, title, viewCount, publishedAt: 1.5 })).toThrow();
  });

  it('reads legacy bloggers and requires complete Bilibili profile fields when present', () => {
    const stored = toStoredBloggerDocument(BLOGGERS[0]);
    const legacy = { ...stored };
    delete legacy.platform;
    delete legacy.platformAccountId;
    delete legacy.platformUrl;
    delete legacy.followerCount;
    delete legacy.followerCountUpdatedAt;
    expect(parseBloggerDocument(legacy)).not.toHaveProperty('platform');
    expect(legacy).not.toHaveProperty('bvid');
    expect(legacy).not.toHaveProperty('videoCoverPath');

    const complete = {
      ...legacy,
      platform: 'bilibili',
      platformAccountId: '1781681364',
      platformUrl: 'https://space.bilibili.com/1781681364',
      followerCount: 522843,
      followerCountUpdatedAt: 1_785_381_021_392
    };
    expect(parseBloggerDocument(complete)).toMatchObject({
      platformAccountId: '1781681364',
      followerCount: 522843
    });
    expect(() => parseBloggerDocument({ ...legacy, platform: 'bilibili' })).toThrow();
    expect(() => parseBloggerDocument({ ...complete, platformAccountId: 'mid-1' })).toThrow();
    expect(() => parseBloggerDocument({ ...complete, platformUrl: 'https://space.bilibili.com/1' })).toThrow();
    expect(() => parseBloggerDocument({ ...complete, followerCount: -1 })).toThrow();
    expect(() => parseBloggerDocument({ ...complete, followerCount: 1.5 })).toThrow();
    expect(() => parseBloggerDocument({ ...complete, followerCountUpdatedAt: 1.5 })).toThrow();
  });

  it('validates visit video audit actions against their unique target type', () => {
    const audit = {
      _id: 'a'.repeat(64),
      actorAdminId: 'b'.repeat(64),
      environmentKind: 'test',
      action: 'saveVisitVideo',
      targetType: 'visit_video',
      targetId: visitVideo.id,
      operationId: 'operation-video-1',
      requestId: 'request-video-1',
      inputHash: 'c'.repeat(64),
      before: null,
      after: visitVideo,
      createdAt: 1
    };

    expect(parseAuditDocument(audit)).toMatchObject({
      action: 'saveVisitVideo',
      targetType: 'visit_video',
      after: visitVideo
    });
    expect(() => parseAuditDocument({ ...audit, targetType: 'blogger' })).toThrow();
  });
});
