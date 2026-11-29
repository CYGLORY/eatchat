import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdminAuditPage,
  AdminCatalogPage,
  AdminDashboard,
  AdminFeedbackItem,
  AdminFeedbackPage,
  AdminListItem,
  AdminVisitVideoPage
} from '../../shared/admin-types';
import type { Blogger } from '../../../miniprogram/models/blogger';
import type { Image } from '../../../miniprogram/models/image';
import type { Store } from '../../../miniprogram/models/store';
import type { VisitVideo } from '../../../miniprogram/models/visit-video';
import type { StoredAdminDocument } from '../../shared/admin-documents';
import type { StoredAuditDocument } from '../../shared/audit-documents';
import {
  toStoredStoreDocument,
  type StoredVisitVideoDocument,
  type StoredBloggerDocument,
  type StoredStoreDocument
} from '../../shared/catalog-documents';
import type { StoredImageDocument } from '../../shared/image-documents';
import type { EnvironmentKind } from '../../shared/database-schema';
import type { CloudEnvelope } from '../../shared/envelope';
import { CloudFunctionError } from '../../shared/errors';
import { hashOpenId } from '../../shared/identity';
import type { CloudFunctionContext } from '../../shared/types';
import {
  createAdminDataSource,
  type AdminDataSource,
  type AdminDatabase,
  type AdminImagePage,
  type AdminImageQuery,
  type AdminQuery,
  type AdminTransaction,
  type ImageReferenceMap
} from './admin-data-source';
import { handleAdminCatalog } from './handler';
import type { GeocoderAdapter } from './geocoder';

const cloudHarness = vi.hoisted(() => {
  interface DynamicDatabase {
    collection(name: string): unknown;
    runTransaction(work: (transaction: unknown) => Promise<unknown>): Promise<unknown>;
  }
  const state = {
    openId: '',
    database: null as DynamicDatabase | null,
    databaseOptions: [] as unknown[],
    contextCalls: 0,
    initCalls: [] as unknown[]
  };
  function currentDatabase(): DynamicDatabase {
    if (state.database === null) throw new Error('database harness is not configured');
    return state.database;
  }
  const database = {
    collection(name: string) {
      return currentDatabase().collection(name);
    },
    runTransaction(work: (transaction: unknown) => Promise<unknown>) {
      return currentDatabase().runTransaction(work);
    }
  };
  return {
    state,
    setDatabase(value: unknown) {
      state.database = value as DynamicDatabase;
    },
    cloud: {
      DYNAMIC_CURRENT_ENV: 'current',
      init(options: unknown) {
        state.initCalls.push(options);
      },
      database(options: unknown) {
        state.databaseOptions.push(options);
        return database;
      },
      getWXContext() {
        state.contextCalls += 1;
        return { OPENID: state.openId };
      }
    }
  };
});

vi.mock('wx-server-sdk', () => ({ default: cloudHarness.cloud }));

const tcbHarness = vi.hoisted(() => {
  const state = { uid: '', customUserId: '' };
  return {
    state,
    nodeSdk: {
      init() {
        return {
          auth() {
            return {
              getUserInfo() {
                return {
                  openId: '',
                  appId: 'test-app',
                  uid: state.uid,
                  customUserId: state.customUserId,
                  isAnonymous: false
                };
              }
            };
          }
        };
      }
    }
  };
});

vi.mock('@cloudbase/node-sdk', () => ({ default: tcbHarness.nodeSdk }));

const { main } = await import('./index');

type WriteAction =
  | 'saveStore'
  | 'saveBlogger'
  | 'saveVisitVideo'
  | 'setStoreStatus'
  | 'setBloggerStatus'
  | 'setVisitVideoStatus'
  | 'deleteStore'
  | 'deleteBlogger'
  | 'deleteVisitVideo';

const openId = 'catalog-admin-openid';
const adminId = hashOpenId(openId);
const context: CloudFunctionContext = { openId, requestId: 'request-1' };
const originalAppEnvironmentKind = process.env.APP_ENV_KIND;

function store(overrides: Partial<Store> = {}): Store {
  return {
    id: 'store-1',
    name: '门店 A',
    category: '青海酸奶',
    averagePriceCents: 6800,
    cityName: '西宁',
    cityCode: '630100',
    address: '城中区示例路 1 号',
    latitude: 36.6171,
    longitude: 101.7782,
    coordinateSystem: 'gcj02',
    dataSource: 'manual',
    imagePath: 'cloud://test/store-1.jpg',
    bloggerIds: [],
    tags: ['本地特色'],
    isLocalSpecialty: true,
    status: 'draft',
    revision: 1,
    createdAt: 1_720_000_000_000,
    updatedAt: 1_720_000_000_000,
    ...overrides
  };
}

function blogger(overrides: Partial<Blogger> = {}): Blogger {
  return {
    id: 'blogger-1',
    name: '博主 A',
    bio: '记录西宁美食',
    avatarPath: 'cloud://test/blogger-1.jpg',
    followerLabel: '10 万粉丝',
    regions: ['西宁'],
    storeIds: [],
    status: 'draft',
    revision: 1,
    createdAt: 1_720_000_000_000,
    updatedAt: 1_720_000_000_000,
    ...overrides
  };
}

function visitVideo(overrides: Partial<VisitVideo> = {}): VisitVideo {
  return {
    id: 'video-bilibili-BV1F93i6AETB',
    platform: 'bilibili',
    bvid: 'BV1F93i6AETB',
    sourceUrl: 'https://www.bilibili.com/video/BV1F93i6AETB',
    coverPath: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
    bloggerId: 'blogger-bilibili-1781681364',
    storeIds: ['store-xiamen-asan-dapaidang-yueyangxili'],
    status: 'draft',
    revision: 1,
    createdAt: 1_720_000_000_000,
    updatedAt: 1_720_000_000_000,
    ...overrides
  };
}

function enabledAdmin(overrides: Partial<StoredAdminDocument> = {}): StoredAdminDocument {
  return {
    _id: adminId,
    role: 'catalog_admin',
    status: 'enabled',
    createdByAdminId: adminId,
    createdAt: 1_720_000_000_000,
    updatedAt: 1_720_000_000_000,
    ...overrides
  };
}

function cloneMap<T extends object>(source: Map<string, T>): Map<string, T> {
  return new Map([...source].map(([id, value]) => [id, structuredClone(value)]));
}

class MemoryAdminSource implements AdminDataSource {
  admins = new Map<string, StoredAdminDocument>();
  environmentKind: EnvironmentKind | null = 'test';
  stores = new Map<string, Store>();
  bloggers = new Map<string, Blogger>();
  visitVideos = new Map<string, VisitVideo>();
  images = new Map<string, Image>();
  auditLogs = new Map<string, StoredAuditDocument>();
  feedbacks = new Map<string, AdminFeedbackItem>();
  failBusinessWrite = false;
  failAuditWrite = false;
  transactionFailure: unknown = null;

  constructor() {
    this.admins.set(adminId, enabledAdmin());
  }

  async getAdmin(id: string): Promise<StoredAdminDocument | null> {
    const value = this.admins.get(id);
    return value === undefined ? null : structuredClone(value);
  }

  async getEnvironmentKind(): Promise<EnvironmentKind | null> {
    return this.environmentKind;
  }

  async getDashboard(): Promise<AdminDashboard> {
    const empty = () => ({ draft: 0, published: 0, offline: 0 });
    const storeCounts = empty();
    const bloggerCounts = empty();
    for (const value of this.stores.values()) storeCounts[value.status] += 1;
    for (const value of this.bloggers.values()) bloggerCounts[value.status] += 1;
    return { storeCounts, bloggerCounts };
  }

  async listStores(query: { page?: number; pageSize?: number; status?: Store['status'] }): Promise<AdminCatalogPage> {
    return this.page([...this.stores.values()], query);
  }

  async listBloggers(query: { page?: number; pageSize?: number; status?: Blogger['status'] }): Promise<AdminCatalogPage> {
    return this.page([...this.bloggers.values()], query);
  }

  private page(
    values: Array<Store | Blogger>,
    query: { page?: number; pageSize?: number; status?: Store['status'] }
  ): AdminCatalogPage {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const filtered = values
      .filter((value) => query.status === undefined || value.status === query.status)
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const offset = (page - 1) * pageSize;
    return {
      items: filtered.slice(offset, offset + pageSize).map((value) => ({
        id: value.id,
        name: value.name,
        status: value.status,
        revision: value.revision,
        updatedAt: value.updatedAt
      })),
      page,
      pageSize,
      hasMore: offset + pageSize < filtered.length
    };
  }

  async getStore(id: string): Promise<Store | null> {
    return structuredClone(this.stores.get(id) ?? null);
  }

  async getBlogger(id: string): Promise<Blogger | null> {
    return structuredClone(this.bloggers.get(id) ?? null);
  }

  async listVisitVideos(query: { page?: number; pageSize?: number; status?: VisitVideo['status'] }): Promise<AdminVisitVideoPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const values = [...this.visitVideos.values()]
      .filter((value) => query.status === undefined || value.status === query.status)
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const offset = (page - 1) * pageSize;
    return {
      items: values.slice(offset, offset + pageSize).map((value) => ({
        id: value.id,
        bvid: value.bvid,
        status: value.status,
        revision: value.revision,
        updatedAt: value.updatedAt
      })),
      page,
      pageSize,
      hasMore: offset + pageSize < values.length
    };
  }

  async getVisitVideo(id: string): Promise<VisitVideo | null> {
    return structuredClone(this.visitVideos.get(id) ?? null);
  }

  async getImage(id: string): Promise<Image | null> {
    return structuredClone(this.images.get(id) ?? null);
  }

  async listImages(query: AdminImageQuery): Promise<AdminImagePage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const values = [...this.images.values()]
      .filter((value) => query.directory === undefined || value.directory === query.directory)
      .filter((value) => query.associationType === undefined || value.associationType === query.associationType)
      .filter((value) => query.status === undefined || value.status === query.status)
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const offset = (page - 1) * pageSize;
    return {
      items: values.slice(offset, offset + pageSize).map((value) => ({
        id: value.id,
        fileId: value.fileId,
        directory: value.directory,
        title: value.title,
        associationType: value.associationType,
        associationId: value.associationId,
        associationName: null,
        status: value.status,
        revision: value.revision,
        updatedAt: value.updatedAt
      })),
      page,
      pageSize,
      hasMore: offset + pageSize < values.length
    };
  }

  async findVisitVideoByBloggerId(bloggerId: string): Promise<VisitVideo | null> {
    for (const value of this.visitVideos.values()) {
      if (value.bloggerId === bloggerId) return structuredClone(value);
    }
    return null;
  }

  async findVisitVideoByBvid(bvid: string): Promise<VisitVideo | null> {
    for (const value of this.visitVideos.values()) {
      if (value.bvid === bvid) return structuredClone(value);
    }
    return null;
  }

  async findVisitVideoReferencingStore(storeId: string): Promise<VisitVideo | null> {
    for (const value of this.visitVideos.values()) {
      if (value.storeIds.includes(storeId)) return structuredClone(value);
    }
    return null;
  }

  async findBloggerByPlatformAccountId(platformAccountId: string): Promise<Blogger | null> {
    for (const value of this.bloggers.values()) {
      if (value.platformAccountId === platformAccountId) return structuredClone(value);
    }
    return null;
  }

  async findStoreByNameAndCity(name: string, cityName: string): Promise<Store | null> {
    for (const value of this.stores.values()) {
      if (value.name === name && value.cityName === cityName) return structuredClone(value);
    }
    return null;
  }

  async findImageByAssociation(associationType: Image['associationType'], associationId: string): Promise<Image | null> {
    for (const value of this.images.values()) {
      if (value.associationType === associationType && value.associationId === associationId) {
        return structuredClone(value);
      }
    }
    return null;
  }

  async findImageReferences(fileIds: string[]): Promise<ImageReferenceMap> {
    const map: ImageReferenceMap = {};
    fileIds.forEach((fileId) => { map[fileId] = { bloggers: [], videos: [], stores: [] }; });
    return map;
  }

  async listAuditLogs(query: {
    page?: number;
    pageSize?: number;
    targetType?: 'store' | 'blogger' | 'visit_video';
    targetId?: string;
  }): Promise<AdminAuditPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const filtered = [...this.auditLogs.values()]
      .filter((item) => query.targetType === undefined || item.targetType === query.targetType)
      .filter((item) => query.targetId === undefined || item.targetId === query.targetId)
      .sort((left, right) => right.createdAt - left.createdAt);
    const offset = (page - 1) * pageSize;
    return {
      items: filtered.slice(offset, offset + pageSize).map((item) => ({
        id: item._id,
        action: item.action,
        targetType: item.targetType,
        targetId: item.targetId,
        environmentKind: item.environmentKind,
        createdAt: item.createdAt
      })),
      page,
      pageSize,
      hasMore: offset + pageSize < filtered.length
    };
  }

  async listFeedback(query: {
    page?: number;
    pageSize?: number;
    status?: 'pending' | 'resolved' | 'rejected';
    storeId?: string;
  }): Promise<AdminFeedbackPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const filtered = [...this.feedbacks.values()]
      .filter((item) => query.status === undefined || item.status === query.status)
      .filter((item) => query.storeId === undefined || item.storeId === query.storeId)
      .sort((left, right) => right.createdAt - left.createdAt);
    const offset = (page - 1) * pageSize;
    return {
      items: filtered.slice(offset, offset + pageSize),
      page,
      pageSize,
      hasMore: offset + pageSize < filtered.length
    };
  }

  async reviewFeedback(
    id: string,
    status: 'resolved' | 'rejected',
    handleNote: string | undefined,
    _adminId: string,
    now: number
  ): Promise<void> {
    const current = this.feedbacks.get(id);
    if (current === undefined) throw new CloudFunctionError('NOT_FOUND', '没有找到对应反馈');
    if (current.status !== 'pending') throw new CloudFunctionError('CONFLICT', '该反馈已处理');
    this.feedbacks.set(id, {
      ...current,
      status,
      handledAt: now,
      ...(handleNote === undefined ? {} : { handleNote })
    });
  }

  async listAdmins(query: {
    page?: number;
    pageSize?: number;
    role?: 'super_admin' | 'catalog_admin';
    status?: 'enabled' | 'disabled';
  }): Promise<{
    items: Array<{
      id: string;
      identityKind: 'web' | 'wx' | null;
      role: 'super_admin' | 'catalog_admin';
      status: 'enabled' | 'disabled';
      createdAt: number;
      updatedAt: number;
    }>;
    page: number;
    pageSize: number;
    hasMore: boolean;
  }> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const filtered = [...this.admins.values()]
      .filter((item) => query.role === undefined || item.role === query.role)
      .filter((item) => query.status === undefined || item.status === query.status)
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const offset = (page - 1) * pageSize;
    return {
      items: filtered.slice(offset, offset + pageSize).map((item) => ({
        id: item._id,
        identityKind: item.identity?.kind ?? null,
        role: item.role,
        status: item.status,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      })),
      page,
      pageSize,
      hasMore: offset + pageSize < filtered.length
    };
  }

  async transaction<T>(work: (tx: AdminTransaction) => Promise<T>): Promise<T> {
    if (this.transactionFailure !== null) throw this.transactionFailure;
    const stores = cloneMap(this.stores);
    const bloggers = cloneMap(this.bloggers);
    const visitVideos = cloneMap(this.visitVideos);
    const images = cloneMap(this.images);
    const audits = cloneMap(this.auditLogs);
    const admins = cloneMap(this.admins);
    const result = await work({
      getStore: async (id) => structuredClone(stores.get(id) ?? null),
      getBlogger: async (id) => structuredClone(bloggers.get(id) ?? null),
      getVisitVideo: async (id) => structuredClone(visitVideos.get(id) ?? null),
      getImage: async (id) => structuredClone(images.get(id) ?? null),
      findImageByAssociation: async (associationType, associationId) => {
        for (const value of images.values()) {
          if (value.associationType === associationType && value.associationId === associationId) {
            return structuredClone(value);
          }
        }
        return null;
      },
      findVisitVideoByBloggerId: async (bloggerId) => {
        for (const value of visitVideos.values()) {
          if (value.bloggerId === bloggerId) return structuredClone(value);
        }
        return null;
      },
      findVisitVideoReferencingStore: async (storeId) => {
        for (const value of visitVideos.values()) {
          if (value.storeIds.includes(storeId)) return structuredClone(value);
        }
        return null;
      },
      findImageReferences: async (fileIds: string[]) => {
        const map: Record<string, { bloggers: { id: string; name: string }[]; videos: { id: string; bvid: string; title: string }[]; stores: { id: string; name: string }[] }> = {};
        for (const fileId of fileIds) {
          map[fileId] = { bloggers: [], videos: [], stores: [] };
        }
        for (const value of bloggers.values()) {
          if (map[value.avatarPath]) map[value.avatarPath].bloggers.push({ id: value.id, name: value.name });
        }
        for (const value of visitVideos.values()) {
          if (map[value.coverPath]) map[value.coverPath].videos.push({ id: value.id, bvid: value.bvid, title: value.title ?? '' });
        }
        for (const value of stores.values()) {
          if (map[value.imagePath]) map[value.imagePath].stores.push({ id: value.id, name: value.name });
        }
        return map;
      },
      putStore: async (value: StoredStoreDocument) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        const { _id, searchText, ...document } = value;
        void searchText;
        stores.set(_id, structuredClone({ ...document, id: _id }));
      },
      putBlogger: async (value: StoredBloggerDocument) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        const { _id, searchText, ...document } = value;
        void searchText;
        bloggers.set(_id, structuredClone({ ...document, id: _id }));
      },
      putVisitVideo: async (value: StoredVisitVideoDocument) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        const { _id, ...document } = value;
        visitVideos.set(_id, structuredClone({ ...document, id: _id }));
      },
      removeStore: async (id: string) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        stores.delete(id);
      },
      removeBlogger: async (id: string) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        bloggers.delete(id);
      },
      removeVisitVideo: async (id: string) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        visitVideos.delete(id);
      },
      putImage: async (value: StoredImageDocument) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        const { _id, ...document } = value;
        images.set(_id, structuredClone({ ...document, id: _id }));
      },
      removeImage: async (id: string) => {
        if (this.failBusinessWrite) throw new Error('business write failed');
        images.delete(id);
      },
      getAdmin: async (id) => {
        const value = admins.get(id);
        return value === undefined ? null : structuredClone(value);
      },
      countEnabledSuperAdmins: async () => {
        let count = 0;
        for (const value of admins.values()) {
          if (value.role === 'super_admin' && value.status === 'enabled') count += 1;
        }
        return count;
      },
      putAdmin: async (value: StoredAdminDocument) => {
        admins.set(value._id, structuredClone(value));
      },
      getAudit: async (id) => structuredClone(audits.get(id) ?? null),
      putAudit: async (value: StoredAuditDocument) => {
        if (this.failAuditWrite) throw new Error('audit write failed');
        audits.set(value._id, structuredClone(value));
      }
    });
    this.stores = stores;
    this.bloggers = bloggers;
    this.visitVideos = visitVideos;
    this.images = images;
    this.auditLogs = audits;
    this.admins = admins;
    return result;
  }
}

function validStoreDraft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'store-1',
    name: '门店 A',
    category: '青海酸奶',
    averagePriceCents: 6800,
    cityName: '西宁',
    cityCode: '630100',
    address: '城中区示例路 1 号',
    latitude: 36.6171,
    longitude: 101.7782,
    dataSource: 'manual',
    imagePath: 'cloud://test/store-1.jpg',
    bloggerIds: [],
    tags: ['本地特色'],
    isLocalSpecialty: true,
    ...overrides
  };
}

function validBloggerDraft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'blogger-1',
    name: '博主 A',
    bio: '记录西宁美食',
    avatarPath: 'cloud://test/blogger-1.jpg',
    platform: 'bilibili',
    platformAccountId: '1781681364',
    platformUrl: 'https://space.bilibili.com/1781681364',
    followerCount: 522843,
    followerCountUpdatedAt: 1_785_381_021_392,
    regions: ['西宁'],
    storeIds: [],
    ...overrides
  };
}

function validVisitVideoDraft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    bvid: 'BV1F93i6AETB',
    coverPath: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
    bloggerId: 'blogger-bilibili-1781681364',
    storeIds: ['store-xiamen-asan-dapaidang-yueyangxili'],
    ...overrides
  };
}

function sourceWithPublishedRelations(): MemoryAdminSource {
  const source = new MemoryAdminSource();
  source.bloggers.set('blogger-bilibili-1781681364', blogger({
    id: 'blogger-bilibili-1781681364',
    storeIds: ['store-xiamen-asan-dapaidang-yueyangxili'],
    status: 'published'
  }));
  source.stores.set('store-xiamen-asan-dapaidang-yueyangxili', store({
    id: 'store-xiamen-asan-dapaidang-yueyangxili',
    bloggerIds: ['blogger-bilibili-1781681364'],
    status: 'published'
  }));
  return source;
}

function writeEvent(
  action: WriteAction,
  draftOrStatus: Record<string, unknown>,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const key = action === 'saveStore' ? 'store'
    : action === 'saveBlogger' ? 'blogger'
      : action === 'saveVisitVideo' ? 'video'
      : null;
  return {
    action,
    ...(key === null ? draftOrStatus : { [key]: draftOrStatus }),
    operationId: 'operation-1',
    expectedRevision: 1,
    confirmedProduction: false,
    ...overrides
  };
}

function call(
  source: MemoryAdminSource,
  event: Record<string, unknown>,
  callContext: CloudFunctionContext = context,
  environment: Record<string, string | undefined> = { APP_ENV_KIND: 'test' },
  geocoder?: GeocoderAdapter,
  resetPassword?: (uid: string, password: string) => Promise<void>
): Promise<CloudEnvelope<unknown>> {
  return handleAdminCatalog(event, callContext, source, environment, geocoder, resetPassword);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_730_000_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  if (originalAppEnvironmentKind === undefined) delete process.env.APP_ENV_KIND;
  else process.env.APP_ENV_KIND = originalAppEnvironmentKind;
});

describe('admin catalog authorization and reads', () => {
  it('rejects a request without server identity', async () => {
    const result = await call(new MemoryAdminSource(), { action: 'getCapabilities' }, { requestId: 'request-1' });
    expect(result.error?.code).toBe('UNAUTHENTICATED');
  });

  it.each([
    { label: 'unknown', admin: null },
    { label: 'disabled', admin: enabledAdmin({ status: 'disabled' }) }
  ])('rejects an $label administrator', async ({ admin }) => {
    const source = new MemoryAdminSource();
    if (admin === null) source.admins.clear();
    else source.admins.set(admin._id, admin);
    const result = await call(source, { action: 'getCapabilities' });
    expect(result.error?.code).toBe('FORBIDDEN');
  });

  it.each([
    { label: 'uninitialized', stored: null, expected: 'UNAVAILABLE' },
    { label: 'drifted', stored: 'production' as const, expected: 'FORBIDDEN' }
  ])('rejects an $label database environment', async ({ stored, expected }) => {
    const source = new MemoryAdminSource();
    source.environmentKind = stored;
    const result = await call(source, { action: 'getCapabilities' });
    expect(result.error?.code).toBe(expected);
  });

  it('returns capabilities from server-side role and environment state', async () => {
    const source = new MemoryAdminSource();
    const result = await call(source, {
      action: 'getCapabilities',
      tcbContext: { env: 'client-forged-environment' },
      userInfo: { openId: 'client-forged-openid' }
    });
    expect(result.data).toEqual({
      environmentKind: 'test',
      role: 'catalog_admin',
      canManageCatalog: true,
      canViewAudit: true,
      requiresProductionConfirmation: false
    });
  });

  it('returns dashboard counts and unpublished administrator details', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store({ status: 'draft' }));
    source.bloggers.set('blogger-1', blogger({ status: 'offline' }));

    const dashboard = await call(source, { action: 'getDashboard' });
    const storeDetail = await call(source, { action: 'getStore', id: 'store-1' });
    const bloggerDetail = await call(source, { action: 'getBlogger', id: 'blogger-1' });

    expect(dashboard.data).toEqual({
      storeCounts: { draft: 1, published: 0, offline: 0 },
      bloggerCounts: { draft: 0, published: 0, offline: 1 }
    });
    expect(storeDetail.data).toMatchObject({ id: 'store-1', status: 'draft' });
    expect(bloggerDetail.data).toMatchObject({ id: 'blogger-1', status: 'offline' });
  });

  it('paginates catalog summaries with a maximum page size of 50', async () => {
    const source = new MemoryAdminSource();
    for (let index = 1; index <= 55; index += 1) {
      const id = `store-${index}`;
      source.stores.set(id, store({ id, name: `门店 ${index}`, updatedAt: index }));
    }

    const result = await call(source, {
      action: 'listStores',
      query: { page: 1, pageSize: 50, status: 'draft' }
    });

    expect(result.data).toMatchObject({ page: 1, pageSize: 50, hasMore: true });
    expect((result.data as AdminCatalogPage).items).toHaveLength(50);
  });

  it('lists blogger summaries through the blogger action', async () => {
    const source = new MemoryAdminSource();
    source.bloggers.set('blogger-1', blogger());
    const result = await call(source, {
      action: 'listBloggers',
      query: { status: 'draft' }
    });
    expect(result.data).toEqual({
      items: [{
        id: 'blogger-1',
        name: '博主 A',
        status: 'draft',
        revision: 1,
        updatedAt: 1_720_000_000_000
      }],
      page: 1,
      pageSize: 20,
      hasMore: false
    });
  });

  it('validates action, pagination and missing details', async () => {
    const source = new MemoryAdminSource();
    const unknown = await call(source, { action: 'deleteStore' });
    const badPage = await call(source, { action: 'listBloggers', query: { page: 0 } });
    const missing = await call(source, { action: 'getStore', id: 'missing-store' });
    expect(unknown.error?.code).toBe('INVALID_ARGUMENT');
    expect(badPage.error?.code).toBe('INVALID_ARGUMENT');
    expect(missing.error?.code).toBe('NOT_FOUND');
  });

  it('logs only invalid test-request field names for deployment diagnostics', async () => {
    const source = new MemoryAdminSource();
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const result = await call(source, {
        action: 'getCapabilities',
        tcbContext: { openId: 'must-not-be-logged' },
        userInfo: { openId: 'must-not-be-logged' },
        unexpected: 'must-not-be-logged'
      });

      expect(result.error?.code).toBe('INVALID_ARGUMENT');
      expect(log).toHaveBeenCalledWith(JSON.stringify({
        diagnostic: 'test-admin-catalog-invalid-request-fields',
        fields: ['action', 'tcbContext', 'unexpected', 'userInfo']
      }));
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('must-not-be-logged'));
    } finally {
      log.mockRestore();
    }
  });

  it('lists and reads visit video details through fixed admin actions', async () => {
    const source = sourceWithPublishedRelations();
    const video = visitVideo({ status: 'published' });
    source.visitVideos.set(video.id, video);

    const listed = await call(source, {
      action: 'listVisitVideos',
      query: { status: 'published', page: 1, pageSize: 20 }
    });
    const detailed = await call(source, { action: 'getVisitVideo', id: video.id });

    expect((listed.data as AdminVisitVideoPage).items).toMatchObject([{
      id: video.id,
      bvid: video.bvid,
      status: 'published'
    }]);
    expect(detailed.data).toEqual(video);
  });
});

describe('admin catalog address geocoding', () => {
  const candidates = [
    {
      name: '一品香砂锅米线(近华浦路店)',
      address: '云南省昆明市西山区近华浦路16号',
      latitude: 25.043897,
      longitude: 102.674554
    }
  ];

  it('resolves candidates with the server-side map key and validated keyword/city', async () => {
    const source = new MemoryAdminSource();
    const geocoder = vi.fn<GeocoderAdapter>(async () => candidates);

    const result = await call(
      source,
      { action: 'geocodeAddress', keyword: '一品香砂锅米线', city: '昆明市' },
      context,
      { APP_ENV_KIND: 'test', TENCENT_MAP_KEY: 'server-map-key' },
      geocoder
    );

    expect(result.ok).toBe(true);
    expect(result.data).toEqual(candidates);
    expect(geocoder).toHaveBeenCalledWith({
      keyword: '一品香砂锅米线',
      city: '昆明市',
      key: 'server-map-key'
    });
  });

  it('rejects geocoding when the map key is not configured', async () => {
    const source = new MemoryAdminSource();
    const result = await call(source, { action: 'geocodeAddress', keyword: '一品香', city: '昆明市' });
    expect(result.error?.code).toBe('UNAVAILABLE');
  });

  it.each([
    { keyword: '   ' },
    { keyword: '' }
  ])('validates geocode request fields %#', async (override) => {
    const source = new MemoryAdminSource();
    const result = await call(source, {
      action: 'geocodeAddress',
      city: '昆明市',
      ...override
    });
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('keeps geocoding behind administrator authorization', async () => {
    const source = new MemoryAdminSource();
    source.admins.clear();
    const result = await call(source, {
      action: 'geocodeAddress',
      keyword: '一品香',
      city: '昆明市'
    });
    expect(result.error?.code).toBe('FORBIDDEN');
  });
});

describe('admin catalog audited writes', () => {
  it('creates a deterministic visit video and rejects client-owned generated fields', async () => {
    const source = sourceWithPublishedRelations();
    const created = await call(source, writeEvent(
      'saveVisitVideo',
      validVisitVideoDraft(),
      { expectedRevision: 0, operationId: 'operation-video-create' }
    ));
    const rejected = await call(source, writeEvent(
      'saveVisitVideo',
      validVisitVideoDraft({ sourceUrl: 'https://evil.example/video' }),
      { expectedRevision: 0, operationId: 'operation-video-forged' }
    ));

    expect(created.data).toMatchObject({
      id: 'video-bilibili-BV1F93i6AETB',
      sourceUrl: 'https://www.bilibili.com/video/BV1F93i6AETB',
      status: 'draft',
      revision: 1
    });
    expect(rejected.error?.code).toBe('INVALID_ARGUMENT');
    expect(source.visitVideos).toHaveLength(1);
  });

  it('requires existing mutually projected visit video references', async () => {
    const source = sourceWithPublishedRelations();
    source.stores.get('store-xiamen-asan-dapaidang-yueyangxili')!.bloggerIds = [];

    const result = await call(source, writeEvent(
      'saveVisitVideo',
      validVisitVideoDraft(),
      { expectedRevision: 0, operationId: 'operation-video-references' }
    ));

    expect(result.error?.code).toBe('CONFLICT');
    expect(source.visitVideos).toHaveLength(0);
  });

  it('publishes a visit video only after its blogger and stores are published', async () => {
    const source = sourceWithPublishedRelations();
    source.bloggers.get('blogger-bilibili-1781681364')!.status = 'draft';
    source.visitVideos.set('video-bilibili-BV1F93i6AETB', visitVideo());

    const result = await call(source, writeEvent(
      'setVisitVideoStatus',
      { id: 'video-bilibili-BV1F93i6AETB', status: 'published' },
      { operationId: 'operation-video-publish' }
    ));

    expect(result.error?.code).toBe('CONFLICT');
    expect(source.visitVideos.get('video-bilibili-BV1F93i6AETB')?.status).toBe('draft');
  });

  it('supports idempotent visit video updates and audit summaries', async () => {
    const source = sourceWithPublishedRelations();
    const event = writeEvent(
      'saveVisitVideo',
      validVisitVideoDraft(),
      { expectedRevision: 0, operationId: 'operation-video-idempotent' }
    );

    const first = await call(source, event);
    const second = await call(source, event);
    const auditPage = await call(source, {
      action: 'listAuditLogs',
      query: { targetType: 'visit_video', targetId: 'video-bilibili-BV1F93i6AETB' }
    });

    expect(second.data).toEqual(first.data);
    expect(source.visitVideos.get('video-bilibili-BV1F93i6AETB')?.revision).toBe(1);
    expect((auditPage.data as AdminAuditPage).items).toMatchObject([{
      action: 'saveVisitVideo',
      targetType: 'visit_video',
      targetId: 'video-bilibili-BV1F93i6AETB'
    }]);
  });

  it('creates explicitly identified stores and bloggers only at revision zero', async () => {
    const source = new MemoryAdminSource();
    const storeResult = await call(source, writeEvent(
      'saveStore',
      validStoreDraft({ id: 'store-explicit' }),
      { expectedRevision: 0, operationId: 'operation-explicit-store' }
    ));
    const bloggerResult = await call(source, writeEvent(
      'saveBlogger',
      validBloggerDraft({ id: 'blogger-explicit' }),
      { expectedRevision: 0, operationId: 'operation-explicit-blogger' }
    ));

    expect(storeResult.data).toMatchObject({ id: 'store-explicit', revision: 1 });
    expect(bloggerResult.data).toMatchObject({
      id: 'blogger-explicit',
      followerLabel: '52.3万粉丝',
      revision: 1
    });
  });

  it('rejects forged owner and generated fields', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    const result = await call(source, writeEvent('saveStore', validStoreDraft({
      actorAdminId: 'forged',
      searchText: 'forged'
    })));
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    expect(source.auditLogs).toHaveLength(0);
  });

  it('requires explicit confirmation for production writes', async () => {
    const source = new MemoryAdminSource();
    source.environmentKind = 'production';
    source.stores.set('store-1', store());
    const rejected = await call(
      source,
      writeEvent('saveStore', validStoreDraft()),
      context,
      { APP_ENV_KIND: 'production' }
    );
    const accepted = await call(
      source,
      writeEvent('saveStore', validStoreDraft(), { confirmedProduction: true }),
      context,
      { APP_ENV_KIND: 'production' }
    );
    expect(rejected.error?.code).toBe('FORBIDDEN');
    expect(accepted.ok).toBe(true);
  });

  it('creates identifiers and generated fields on the server', async () => {
    const source = new MemoryAdminSource();
    const draft = validStoreDraft();
    delete draft.id;
    const result = await call(source, writeEvent('saveStore', draft, { expectedRevision: 0 }));
    const saved = result.data as Store;
    expect(result.ok).toBe(true);
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(saved).toMatchObject({ revision: 1, status: 'draft', createdAt: 1_730_000_000_000 });
    expect(source.auditLogs).toHaveLength(1);
  });

  it('requires complete platform fields for schema v3 blogger updates', async () => {
    const source = new MemoryAdminSource();
    const draft = validBloggerDraft();
    delete draft.id;
    delete draft.platformAccountId;

    const result = await call(source, writeEvent('saveBlogger', draft, { expectedRevision: 0 }));

    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    expect(source.auditLogs).toHaveLength(0);
  });

  it.each([
    { platformAccountId: 'mid-1' },
    { platformUrl: 'https://space.bilibili.com/1' },
    { followerCount: -1 },
    { followerCount: 1.5 },
    { followerCountUpdatedAt: 1.5 }
  ])('rejects malformed blogger platform fields %#', async (override) => {
    const source = new MemoryAdminSource();
    const result = await call(source, writeEvent(
      'saveBlogger',
      validBloggerDraft({ id: undefined, ...override }),
      { expectedRevision: 0, operationId: `operation-invalid-${JSON.stringify(override)}` }
    ));
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('updates both sides and audit in one transaction', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store({ bloggerIds: ['blogger-old'] }));
    source.bloggers.set('blogger-old', blogger({ id: 'blogger-old', storeIds: ['store-1'] }));
    source.bloggers.set('blogger-1', blogger({ id: 'blogger-1' }));
    source.bloggers.set('blogger-2', blogger({ id: 'blogger-2' }));

    const result = await call(source, writeEvent(
      'saveStore',
      validStoreDraft({ bloggerIds: ['blogger-1', 'blogger-2'] })
    ));

    expect(result.ok).toBe(true);
    expect(source.stores.get('store-1')?.bloggerIds).toEqual(['blogger-1', 'blogger-2']);
    expect(source.bloggers.get('blogger-old')?.storeIds).not.toContain('store-1');
    expect(source.bloggers.get('blogger-1')?.storeIds).toContain('store-1');
    expect(source.bloggers.get('blogger-2')?.storeIds).toContain('store-1');
    expect(source.auditLogs).toHaveLength(1);
  });

  it('updates store relations when saving a blogger', async () => {
    const source = new MemoryAdminSource();
    source.bloggers.set('blogger-1', blogger({ storeIds: ['store-old'] }));
    source.stores.set('store-old', store({ id: 'store-old', bloggerIds: ['blogger-1'] }));
    source.stores.set('store-1', store({ id: 'store-1' }));

    const result = await call(source, writeEvent(
      'saveBlogger',
      validBloggerDraft({ storeIds: ['store-1'] })
    ));

    expect(result.ok).toBe(true);
    expect(source.bloggers.get('blogger-1')?.storeIds).toEqual(['store-1']);
    expect(source.stores.get('store-old')?.bloggerIds).not.toContain('blogger-1');
    expect(source.stores.get('store-1')?.bloggerIds).toContain('blogger-1');
  });

  it('deduplicates relation ids while preserving their first-seen order', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    source.bloggers.set('blogger-1', blogger({
      id: 'blogger-1',
      storeIds: ['store-1', 'store-1']
    }));
    source.bloggers.set('blogger-2', blogger({ id: 'blogger-2' }));

    const result = await call(source, writeEvent(
      'saveStore',
      validStoreDraft({ bloggerIds: ['blogger-2', 'blogger-1', 'blogger-2'] })
    ));

    expect(result.ok).toBe(true);
    expect(source.stores.get('store-1')?.bloggerIds).toEqual(['blogger-2', 'blogger-1']);
    expect(source.bloggers.get('blogger-1')?.storeIds).toEqual(['store-1']);
    expect(source.bloggers.get('blogger-2')?.storeIds).toEqual(['store-1']);
  });

  it('rejects stale revisions and missing relation targets', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store({ revision: 3 }));
    const stale = await call(source, writeEvent(
      'saveStore',
      validStoreDraft(),
      { expectedRevision: 2 }
    ));
    const missingRelation = await call(source, writeEvent(
      'saveStore',
      validStoreDraft({ bloggerIds: ['missing-blogger'] }),
      { operationId: 'operation-2', expectedRevision: 3 }
    ));
    expect(stale.error?.code).toBe('CONFLICT');
    expect(missingRelation.error?.code).toBe('NOT_FOUND');
    expect(source.auditLogs).toHaveLength(0);
  });

  it('returns an identical operation without adding another revision', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    const event = writeEvent('saveStore', validStoreDraft({ name: '门店幂等' }));
    const first = await call(source, event);
    const second = await call(source, event);
    expect(first.ok).toBe(true);
    expect(second.data).toEqual(first.data);
    expect(source.stores.get('store-1')?.revision).toBe(2);
    expect(source.auditLogs).toHaveLength(1);
  });

  it('rejects a reused operation id with a different intent', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    await call(source, writeEvent('saveStore', validStoreDraft({ name: '门店 A' })));
    const differentInput = await call(source, writeEvent('saveStore', validStoreDraft({ name: '门店 B' })));
    const differentAction = await call(source, writeEvent(
      'setStoreStatus',
      { id: 'store-1', status: 'published' }
    ));
    expect(differentInput.error?.code).toBe('CONFLICT');
    expect(differentAction.error?.code).toBe('CONFLICT');
    expect(source.auditLogs).toHaveLength(1);
  });

  it('changes status with revision checks and an audit record', async () => {
    const source = new MemoryAdminSource();
    source.bloggers.set('blogger-1', blogger());
    const result = await call(source, writeEvent(
      'setBloggerStatus',
      { id: 'blogger-1', status: 'published' }
    ));
    expect(result.data).toMatchObject({ id: 'blogger-1', status: 'published', revision: 2 });
    expect(source.auditLogs).toHaveLength(1);
  });

  it('changes store status through the store action', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    const result = await call(source, writeEvent(
      'setStoreStatus',
      { id: 'store-1', status: 'offline' }
    ));
    expect(result.data).toMatchObject({ id: 'store-1', status: 'offline', revision: 2 });
  });

  it.each([
    { label: 'business', failBusinessWrite: true, failAuditWrite: false },
    { label: 'audit', failBusinessWrite: false, failAuditWrite: true }
  ])('rolls back both business and audit writes when the $label write fails', async ({
    failBusinessWrite,
    failAuditWrite
  }) => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    source.failBusinessWrite = failBusinessWrite;
    source.failAuditWrite = failAuditWrite;
    const result = await call(source, writeEvent('saveStore', validStoreDraft({ name: '不应提交' })));
    expect(result.error?.code).toBe('UNAVAILABLE');
    expect(source.stores.get('store-1')).toEqual(store());
    expect(source.auditLogs).toHaveLength(0);
  });

  it('records a safe diagnostic for an unexpected write transaction failure', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    source.failBusinessWrite = true;
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const result = await call(source, writeEvent(
        'saveStore',
        validStoreDraft({ name: '不得写入日志的门店名称' })
      ));

      expect(result.error?.code).toBe('UNAVAILABLE');
      expect(log).toHaveBeenCalledWith(JSON.stringify({
        diagnostic: 'admin-catalog-write-transaction-failure',
        requestId: 'request-1',
        action: 'saveStore',
        stage: 'transaction',
        failureKind: 'unexpected_exception',
        errorCode: 'UNAVAILABLE'
      }));
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining(openId));
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('不得写入日志的门店名称'));
    } finally {
      log.mockRestore();
    }
  });

  it('records a safe diagnostic for a dependency-unavailable transaction failure', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    source.transactionFailure = new CloudFunctionError('UNAVAILABLE', '不得写入日志的底层异常');
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const result = await call(source, writeEvent('saveStore', validStoreDraft()));

      expect(result.error?.code).toBe('UNAVAILABLE');
      expect(log).toHaveBeenCalledWith(JSON.stringify({
        diagnostic: 'admin-catalog-write-transaction-failure',
        requestId: 'request-1',
        action: 'saveStore',
        stage: 'transaction',
        failureKind: 'dependency_unavailable',
        errorCode: 'UNAVAILABLE'
      }));
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('不得写入日志的底层异常'));
    } finally {
      log.mockRestore();
    }
  });

  it('returns sanitized audit summaries without stored request details', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    await call(source, writeEvent('saveStore', validStoreDraft()));
    const result = await call(source, {
      action: 'listAuditLogs',
      query: { targetId: 'store-1' }
    });
    const item = (result.data as AdminAuditPage).items[0] as unknown as Record<string, unknown>;
    expect(item).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{64}$/),
      action: 'saveStore',
      targetType: 'store',
      targetId: 'store-1',
      environmentKind: 'test',
      createdAt: 1_730_000_000_000
    });
    expect(item).not.toHaveProperty('actorAdminId');
    expect(item).not.toHaveProperty('before');
    expect(item).not.toHaveProperty('after');
  });

  it('uses the documented environment, administrator and operation audit id', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    await call(source, writeEvent('saveStore', validStoreDraft()));
    const expectedId = createHash('sha256')
      .update(`test:${adminId}:operation-1`)
      .digest('hex');
    expect([...source.auditLogs.keys()]).toEqual([expectedId]);
  });
});

describe('admin catalog deletions', () => {
  it('deletes a visit video with an audited before snapshot and null after', async () => {
    const source = new MemoryAdminSource();
    const video = visitVideo({ status: 'published' });
    source.visitVideos.set(video.id, video);

    const result = await call(source, writeEvent(
      'deleteVisitVideo',
      { id: video.id }
    ));

    expect(result.data).toEqual({ deletedId: video.id });
    expect(source.visitVideos.has(video.id)).toBe(false);
    expect(source.auditLogs).toHaveLength(1);
    const audit = [...source.auditLogs.values()][0];
    expect(audit.action).toBe('deleteVisitVideo');
    expect(audit.targetType).toBe('visit_video');
    expect(audit.before).toMatchObject({ id: video.id, bvid: video.bvid });
    expect(audit.after).toBeNull();
  });

  it('rejects deleting a blogger who still owns visit videos', async () => {
    const source = new MemoryAdminSource();
    source.bloggers.set('blogger-bilibili-1781681364', blogger({
      id: 'blogger-bilibili-1781681364',
      status: 'published'
    }));
    source.visitVideos.set('video-bilibili-BV1F93i6AETB', visitVideo({ status: 'published' }));

    const result = await call(source, writeEvent(
      'deleteBlogger',
      { id: 'blogger-bilibili-1781681364' }
    ));

    expect(result.error?.code).toBe('CONFLICT');
    expect(result.error?.message).toBe('该博主存在关联探店视频，请先删除视频');
    expect(source.bloggers.has('blogger-bilibili-1781681364')).toBe(true);
    expect(source.auditLogs).toHaveLength(0);
  });

  it('rejects deleting a store referenced by a visit video', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-xiamen-asan-dapaidang-yueyangxili', store({
      id: 'store-xiamen-asan-dapaidang-yueyangxili',
      status: 'published'
    }));
    source.visitVideos.set('video-bilibili-BV1F93i6AETB', visitVideo({ status: 'published' }));

    const result = await call(source, writeEvent(
      'deleteStore',
      { id: 'store-xiamen-asan-dapaidang-yueyangxili' }
    ));

    expect(result.error?.code).toBe('CONFLICT');
    expect(result.error?.message).toBe('该门店被探店视频引用，请先解除引用');
    expect(source.stores.has('store-xiamen-asan-dapaidang-yueyangxili')).toBe(true);
    expect(source.auditLogs).toHaveLength(0);
  });

  it('deletes a store and detaches it from linked bloggers', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store({ bloggerIds: ['blogger-1', 'blogger-2'] }));
    source.bloggers.set('blogger-1', blogger({ id: 'blogger-1', storeIds: ['store-1', 'store-2'] }));
    source.bloggers.set('blogger-2', blogger({ id: 'blogger-2', storeIds: ['store-1'] }));

    const result = await call(source, writeEvent('deleteStore', { id: 'store-1' }));

    expect(result.ok).toBe(true);
    expect(source.stores.has('store-1')).toBe(false);
    expect(source.bloggers.get('blogger-1')?.storeIds).toEqual(['store-2']);
    expect(source.bloggers.get('blogger-2')?.storeIds).toEqual([]);
    expect(source.auditLogs).toHaveLength(1);
  });

  it('deletes a blogger and detaches it from linked stores', async () => {
    const source = new MemoryAdminSource();
    source.bloggers.set('blogger-1', blogger({ storeIds: ['store-1', 'store-2'] }));
    source.stores.set('store-1', store({ id: 'store-1', bloggerIds: ['blogger-1', 'blogger-3'] }));
    source.stores.set('store-2', store({ id: 'store-2', bloggerIds: ['blogger-1'] }));

    const result = await call(source, writeEvent('deleteBlogger', { id: 'blogger-1' }));

    expect(result.ok).toBe(true);
    expect(source.bloggers.has('blogger-1')).toBe(false);
    expect(source.stores.get('store-1')?.bloggerIds).toEqual(['blogger-3']);
    expect(source.stores.get('store-2')?.bloggerIds).toEqual([]);
    expect(source.auditLogs).toHaveLength(1);
  });

  it('rejects deleting a missing entity or stale revision', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store({ revision: 3 }));
    const missing = await call(source, writeEvent('deleteStore', { id: 'missing-store' }, { expectedRevision: 0 }));
    const stale = await call(source, writeEvent('deleteStore', { id: 'store-1' }, { expectedRevision: 2 }));
    expect(missing.error?.code).toBe('NOT_FOUND');
    expect(stale.error?.code).toBe('CONFLICT');
    expect(source.auditLogs).toHaveLength(0);
  });

  it('is idempotent for the same delete operation id', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    const event = writeEvent('deleteStore', { id: 'store-1' });
    const first = await call(source, event);
    const second = await call(source, event);
    expect(first.ok).toBe(true);
    expect(second.data).toEqual(first.data);
    expect(source.stores.has('store-1')).toBe(false);
    expect(source.auditLogs).toHaveLength(1);
  });

  it('rejects a reused delete operation id with a different intent', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    await call(source, writeEvent('deleteStore', { id: 'store-1' }));
    const statusEvent = writeEvent(
      'setStoreStatus',
      { id: 'store-1', status: 'published' },
      { expectedRevision: 1 }
    );
    const result = await call(source, statusEvent);
    expect(result.error?.code).toBe('CONFLICT');
  });

  it('requires explicit production confirmation for deletions', async () => {
    const source = new MemoryAdminSource();
    source.environmentKind = 'production';
    source.stores.set('store-1', store());
    const unconfirmed = await call(
      source,
      writeEvent('deleteStore', { id: 'store-1' }, { confirmedProduction: false }),
      context,
      { APP_ENV_KIND: 'production' }
    );
    expect(unconfirmed.error?.code).toBe('FORBIDDEN');
    expect(source.stores.has('store-1')).toBe(true);
    expect(source.auditLogs).toHaveLength(0);

    const confirmed = await call(
      source,
      writeEvent('deleteStore', { id: 'store-1' }, { confirmedProduction: true, operationId: 'operation-2' }),
      context,
      { APP_ENV_KIND: 'production' }
    );
    expect(confirmed.ok).toBe(true);
    expect(source.stores.has('store-1')).toBe(false);
    expect(source.auditLogs).toHaveLength(1);
  });

  it('rejects malformed deletion payloads', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store());
    const missingId = await call(source, { action: 'deleteStore', operationId: 'operation-1', expectedRevision: 1, confirmedProduction: false });
    const missingRevision = await call(source, { action: 'deleteStore', id: 'store-1', operationId: 'operation-1', confirmedProduction: false });
    const extraField = await call(source, {
      action: 'deleteStore', id: 'store-1', operationId: 'operation-1', expectedRevision: 1,
      confirmedProduction: false, status: 'published'
    });
    expect(missingId.error?.code).toBe('INVALID_ARGUMENT');
    expect(missingRevision.error?.code).toBe('INVALID_ARGUMENT');
    expect(extraField.error?.code).toBe('INVALID_ARGUMENT');
    expect(source.stores.has('store-1')).toBe(true);
  });
});

function transactionDatabase(failCollection: 'stores' | 'audit_logs' | null): {
  database: AdminDatabase;
  documents: Map<string, Record<string, unknown>>;
  state: { setAttempts: string[]; rollbacks: number };
} {
  const initialStore = toStoredStoreDocument(store());
  const documents = new Map<string, Record<string, unknown>>([
    [`stores/${initialStore._id}`, initialStore as unknown as Record<string, unknown>]
  ]);
  const state = { setAttempts: [] as string[], rollbacks: 0 };

  const query = (
    collection: string,
    source: Map<string, Record<string, unknown>>
  ): AdminQuery => {
    const value: AdminQuery = {
      where() { return this; },
      orderBy() { return this; },
      skip() { return this; },
      limit() { return this; },
      async get() { return { data: [], errMsg: 'collection.get:ok' }; },
      async count() { return { total: 0, errMsg: 'collection.count:ok' }; },
      doc(id: string) {
        return {
          async get() {
            return {
              data: structuredClone(source.get(`${collection}/${id}`) ?? null),
              errMsg: 'document.get:ok'
            };
          },
          async set(input: { data: Record<string, unknown> }) {
            state.setAttempts.push(collection);
            if (collection === failCollection) throw new Error(`${collection} write failed`);
            source.set(`${collection}/${id}`, structuredClone({ _id: id, ...input.data }));
            return {
              _id: id,
              errMsg: 'document.set:ok',
              stats: { created: 0, updated: 1 }
            };
          },
          async remove() {
            source.delete(`${collection}/${id}`);
            return { _id: id, errMsg: 'document.remove:ok', stats: { removed: 1 } };
          }
        };
      }
    } satisfies AdminQuery;
    return value;
  };

  const database: AdminDatabase = {
    collection(name) {
      return query(name, documents);
    },
    command: { all: (values) => ({ __all: values }), in: (values) => ({ __in: values }) },
    async runTransaction<T>(work: (transaction: Pick<AdminDatabase, 'collection'>) => Promise<T>): Promise<T> {
      const staged = new Map([...documents].map(([key, value]) => [key, structuredClone(value)]));
      try {
        const result = await work({ collection: (name) => query(name, staged) });
        documents.clear();
        for (const [key, value] of staged) documents.set(key, value);
        return result;
      } catch (error) {
        state.rollbacks += 1;
        throw error;
      }
    }
  };
  return { database, documents, state };
}

function auditDocument(after: Store): StoredAuditDocument {
  const id = createHash('sha256').update(`test:${adminId}:adapter-operation`).digest('hex');
  return {
    _id: id,
    actorAdminId: adminId,
    environmentKind: 'test',
    action: 'saveStore',
    targetType: 'store',
    targetId: after.id,
    operationId: 'adapter-operation',
    requestId: 'adapter-request',
    inputHash: createHash('sha256').update('adapter-input').digest('hex'),
    before: store(),
    after,
    createdAt: 1_730_000_000_000
  };
}

describe('admin catalog CloudBase data source transaction boundary', () => {
  it.each(['stores', 'audit_logs'] as const)(
    'does not commit business or audit state when the %s write fails',
    async (failCollection) => {
      const harness = transactionDatabase(failCollection);
      const source = createAdminDataSource(harness.database);
      const after = store({ name: '事务后门店', revision: 2, updatedAt: 1_730_000_000_000 });
      const audit = auditDocument(after);

      await expect(source.transaction(async (tx) => {
        await tx.putStore(toStoredStoreDocument(after));
        await tx.putAudit(audit);
      })).rejects.toMatchObject({ code: 'UNAVAILABLE' });

      await expect(source.getStore('store-1')).resolves.toEqual(store());
      expect(harness.documents.has(`audit_logs/${audit._id}`)).toBe(false);
      expect(harness.state.rollbacks).toBe(1);
      if (failCollection === 'stores') expect(harness.state.setAttempts).toEqual(['stores']);
      else expect(harness.state.setAttempts).toEqual(['stores', 'audit_logs']);
    }
  );
});

function pagedStoreDatabase(values: Store[]): AdminDatabase {
  return {
    collection(name) {
      if (name !== 'stores') throw new Error('unexpected collection');
      let condition: Record<string, unknown> = {};
      let offset = 0;
      let maximum = 20;
      const query: AdminQuery = {
        where(value) {
          condition = value;
          return this;
        },
        orderBy(field, direction) {
          if (field !== 'updatedAt' || direction !== 'desc') throw new Error('unexpected order');
          return this;
        },
        skip(value) {
          offset = value;
          return this;
        },
        limit(value) {
          maximum = value;
          return this;
        },
        async get() {
          const documents = values
            .filter((value) => condition.status === undefined || value.status === condition.status)
            .sort((left, right) => right.updatedAt - left.updatedAt)
            .slice(offset, offset + maximum)
            .map(toStoredStoreDocument);
          return { data: documents, errMsg: 'collection.get:ok' };
        },
        async count() {
          throw new Error('unexpected count');
        },
        doc() {
          throw new Error('unexpected document read');
        }
      };
      return query;
    },
    command: { all: (values) => ({ __all: values }), in: (values) => ({ __in: values }) },
    async runTransaction() {
      throw new Error('unexpected transaction');
    }
  };
}

describe('admin catalog CloudBase pagination', () => {
  it('returns page two with twenty items and a look-ahead hasMore flag', async () => {
    const values = Array.from({ length: 45 }, (_, index) => store({
      id: `store-${index + 1}`,
      name: `门店 ${index + 1}`,
      updatedAt: 1_720_000_000_000 + index + 1
    }));
    const source = createAdminDataSource(pagedStoreDatabase(values));
    const result = await source.listStores({ page: 2, pageSize: 20, status: 'draft' });
    expect(result.items).toHaveLength(20);
    expect(result).toMatchObject({ page: 2, pageSize: 20, hasMore: true });
  });
});

function entrypointDatabase(webAdminId?: string): AdminDatabase {
  const query = (collection: string): AdminQuery => {
    const value: AdminQuery = {
      where() { return this; },
      orderBy() { return this; },
      skip() { return this; },
      limit() { return this; },
      async get() { return { data: [], errMsg: 'collection.get:ok' }; },
      async count() { return { total: 0, errMsg: 'collection.count:ok' }; },
      doc(id: string) {
        return {
          async get() {
            if (collection === 'admins' || collection === 'test_admins') {
              if (id === adminId) return { data: enabledAdmin(), errMsg: 'document.get:ok' };
              if (webAdminId !== undefined && id === webAdminId) {
                return { data: enabledAdmin({ _id: webAdminId, role: 'super_admin' }), errMsg: 'document.get:ok' };
              }
            }
            if ((collection === 'system_meta' || collection === 'test_system_meta') && id === 'environment') {
              return {
                data: {
                  _id: 'environment',
                  kind: 'test',
                  schemaVersion: 3,
                  updatedAt: 1_720_000_000_000
                },
                errMsg: 'document.get:ok'
              };
            }
            return { data: null, errMsg: 'document.get:ok' };
          },
          async set() {
            throw new Error('unexpected write');
          },
          async remove() {
            throw new Error('unexpected write');
          }
        };
      }
    } satisfies AdminQuery;
    return value;
  };
  return {
    collection: query,
    command: { all: (values) => ({ __all: values }), in: (values) => ({ __in: values }) },
    async runTransaction() {
      throw new Error('unexpected transaction');
    }
  };
}

describe('admin catalog cloud entrypoint', () => {
  it('uses server identity, environment and missing-document database configuration', async () => {
    cloudHarness.setDatabase(entrypointDatabase());
    cloudHarness.state.openId = openId;
    cloudHarness.state.contextCalls = 0;
    process.env.APP_ENV_KIND = 'test';

    const result = await main({ action: 'getCapabilities' });
    const forged = await main({
      action: 'getCapabilities',
      openId: 'client-forged-openid',
      APP_ENV_KIND: 'production'
    });

    expect(result.data).toMatchObject({
      environmentKind: 'test',
      role: 'catalog_admin',
      requiresProductionConfirmation: false
    });
    expect(forged.error?.code).toBe('INVALID_ARGUMENT');
    expect(cloudHarness.state.databaseOptions).toEqual([
      { throwOnNotFound: false },
      { throwOnNotFound: false }
    ]);
    expect(cloudHarness.state.contextCalls).toBe(2);
  });
});

describe('admin catalog web identity authorization', () => {
  const webUid = 'web-user-1';
  const webAdminId = createHash('sha256').update(`web:${webUid}`, 'utf8').digest('hex');

  it('authorizes a web administrator by uid without an openid', async () => {
    const source = new MemoryAdminSource();
    source.admins.clear();
    source.admins.set(webAdminId, enabledAdmin({ _id: webAdminId, role: 'super_admin' }));
    const result = await call(
      source,
      { action: 'getCapabilities' },
      { uid: webUid, requestId: 'request-web' }
    );
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ environmentKind: 'test', role: 'super_admin' });
  });

  it('rejects a web identity without an admins document', async () => {
    const source = new MemoryAdminSource();
    source.admins.clear();
    const result = await call(
      source,
      { action: 'getCapabilities' },
      { uid: webUid, requestId: 'request-web' }
    );
    expect(result.error?.code).toBe('FORBIDDEN');
  });

  it('prefers a web identity when both openid and uid are present', async () => {
    const source = new MemoryAdminSource();
    source.admins.clear();
    source.admins.set(webAdminId, enabledAdmin({ _id: webAdminId, role: 'super_admin' }));
    const result = await call(
      source,
      { action: 'getCapabilities' },
      { openId, uid: webUid, requestId: 'request-both' }
    );
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ role: 'super_admin' });
  });
});

describe('admin catalog createAdmin', () => {
  function createAdminEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      action: 'createAdmin',
      identity: { kind: 'web', uid: 'web-user-1' },
      role: 'catalog_admin',
      status: 'enabled',
      operationId: 'operation-create-admin',
      confirmedProduction: false,
      ...overrides
    };
  }

  it('creates a web administrator as super_admin with an audit record', async () => {
    const source = new MemoryAdminSource();
    source.admins.set(adminId, enabledAdmin({ _id: adminId, role: 'super_admin' }));
    const result = await call(source, createAdminEvent());
    const expectedKey = createHash('sha256').update('web:web-user-1', 'utf8').digest('hex');
    expect(result.data).toEqual({ admin: { id: expectedKey, role: 'catalog_admin', status: 'enabled' } });
    expect(source.admins.get(expectedKey)).toMatchObject({
      _id: expectedKey,
      role: 'catalog_admin',
      status: 'enabled',
      createdByAdminId: adminId
    });
    expect(source.auditLogs).toHaveLength(1);
    expect([...source.auditLogs.values()][0]).toMatchObject({
      action: 'createAdmin',
      targetType: 'admin',
      targetId: expectedKey,
      actorAdminId: adminId
    });
  });

  it('creates a mini program administrator from an openid identity', async () => {
    const source = new MemoryAdminSource();
    source.admins.set(adminId, enabledAdmin({ _id: adminId, role: 'super_admin' }));
    const targetOpenId = 'new-mini-admin-openid';
    const expectedKey = hashOpenId(targetOpenId);
    const result = await call(source, createAdminEvent({
      identity: { kind: 'wx', openId: targetOpenId },
      operationId: 'operation-create-admin-wx'
    }));
    expect(result.data).toEqual({ admin: { id: expectedKey, role: 'catalog_admin', status: 'enabled' } });
    expect(source.admins.get(expectedKey)?.status).toBe('enabled');
  });

  it('rejects createAdmin for a non-super administrator', async () => {
    const source = new MemoryAdminSource();
    source.admins.set(adminId, enabledAdmin({ _id: adminId, role: 'catalog_admin' }));
    const result = await call(source, createAdminEvent({ operationId: 'operation-create-admin-denied' }));
    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.auditLogs).toHaveLength(0);
  });

  it('requires explicit production confirmation for createAdmin', async () => {
    const source = new MemoryAdminSource();
    source.environmentKind = 'production';
    source.admins.set(adminId, enabledAdmin({ _id: adminId, role: 'super_admin' }));
    const rejected = await call(
      source,
      createAdminEvent({ operationId: 'operation-create-admin-prod-reject' }),
      context,
      { APP_ENV_KIND: 'production' }
    );
    expect(rejected.error?.code).toBe('FORBIDDEN');
    expect(source.admins.size).toBe(1);
    expect(source.auditLogs).toHaveLength(0);

    const accepted = await call(
      source,
      createAdminEvent({ operationId: 'operation-create-admin-prod-accept', confirmedProduction: true }),
      context,
      { APP_ENV_KIND: 'production' }
    );
    expect(accepted.ok).toBe(true);
    expect(source.auditLogs).toHaveLength(1);
  });

  it('rejects creating an administrator whose identity key already exists', async () => {
    const source = new MemoryAdminSource();
    source.admins.set(adminId, enabledAdmin({ _id: adminId, role: 'super_admin' }));
    const expectedKey = createHash('sha256').update('web:web-user-1', 'utf8').digest('hex');
    source.admins.set(expectedKey, enabledAdmin({ _id: expectedKey, role: 'catalog_admin' }));
    const result = await call(source, createAdminEvent({ operationId: 'operation-create-admin-duplicate' }));
    expect(result.error?.code).toBe('CONFLICT');
    expect(source.auditLogs).toHaveLength(0);
  });

  it('is idempotent for the same operation id', async () => {
    const source = new MemoryAdminSource();
    source.admins.set(adminId, enabledAdmin({ _id: adminId, role: 'super_admin' }));
    const event = createAdminEvent();
    const first = await call(source, event);
    const second = await call(source, event);
    expect(second.data).toEqual(first.data);
    expect(source.auditLogs).toHaveLength(1);
  });

  it('rejects a non-zero expectedRevision for createAdmin', async () => {
    const source = new MemoryAdminSource();
    const result = await call(source, createAdminEvent({ expectedRevision: 1 }));
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });
});

describe('admin catalog admin management', () => {
  const targetAdminId = createHash('sha256').update('web:web-user-1', 'utf8').digest('hex');

  function superAdminSource(): MemoryAdminSource {
    const source = new MemoryAdminSource();
    source.admins.set(adminId, enabledAdmin({ _id: adminId, role: 'super_admin' }));
    return source;
  }

  function updateAdminEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      action: 'updateAdmin',
      id: targetAdminId,
      role: 'super_admin',
      status: 'enabled',
      operationId: 'operation-update-admin',
      confirmedProduction: false,
      ...overrides
    };
  }

  function resetAdminPasswordEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      action: 'resetAdminPassword',
      id: targetAdminId,
      password: 'NewPassw0rd!',
      operationId: 'operation-reset-admin',
      confirmedProduction: false,
      ...overrides
    };
  }

  function webTarget(overrides: Partial<StoredAdminDocument> = {}): StoredAdminDocument {
    return enabledAdmin({
      _id: targetAdminId,
      role: 'catalog_admin',
      status: 'enabled',
      identity: { kind: 'web', uid: 'web-user-1' },
      ...overrides
    });
  }

  describe('listAdmins', () => {
    it('lists administrators with identity flags and self marking', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, webTarget());
      const wxId = hashOpenId('wx-admin-openid');
      source.admins.set(wxId, enabledAdmin({
        _id: wxId,
        role: 'catalog_admin',
        identity: { kind: 'wx' }
      }));
      const result = await call(source, { action: 'listAdmins', query: { pageSize: 20 } });
      expect(result.ok).toBe(true);
      const items = (result.data as { items: AdminListItem[] }).items;
      const self = items.find((item) => item.id === adminId);
      const web = items.find((item) => item.id === targetAdminId);
      const wx = items.find((item) => item.id === wxId);
      expect(self).toMatchObject({ isSelf: true, canResetPassword: false, identityKind: null });
      expect(web).toMatchObject({ isSelf: false, canResetPassword: true, identityKind: 'web' });
      expect(wx).toMatchObject({ isSelf: false, canResetPassword: false, identityKind: 'wx' });
    });

    it('rejects listAdmins for a catalog administrator', async () => {
      const result = await call(new MemoryAdminSource(), { action: 'listAdmins' });
      expect(result.error?.code).toBe('FORBIDDEN');
    });

    it('filters and paginates administrators', async () => {
      const source = superAdminSource();
      for (let index = 1; index <= 3; index += 1) {
        source.admins.set(`admin-${index}`, enabledAdmin({ _id: `admin-${index}`, updatedAt: index }));
      }
      const page = await call(source, {
        action: 'listAdmins',
        query: { page: 1, pageSize: 2, role: 'catalog_admin', status: 'enabled' }
      });
      expect(page.data).toMatchObject({ page: 1, pageSize: 2, hasMore: true });
      expect((page.data as { items: unknown[] }).items).toHaveLength(2);
    });
  });

  describe('updateAdmin', () => {
    it('updates role and status with an audited before and after', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, webTarget());
      const result = await call(source, updateAdminEvent({ role: 'super_admin', status: 'disabled' }));
      expect(result.data).toEqual({ id: targetAdminId, role: 'super_admin', status: 'disabled' });
      expect(source.admins.get(targetAdminId)).toMatchObject({ role: 'super_admin', status: 'disabled' });
      const audit = [...source.auditLogs.values()][0];
      expect(audit).toMatchObject({
        action: 'updateAdmin',
        targetType: 'admin',
        targetId: targetAdminId,
        actorAdminId: adminId
      });
      expect(audit.before).toEqual({ id: targetAdminId, role: 'catalog_admin', status: 'enabled' });
      expect(audit.after).toEqual({ id: targetAdminId, role: 'super_admin', status: 'disabled' });
    });

    it('rejects modifying your own account', async () => {
      const source = superAdminSource();
      const result = await call(source, updateAdminEvent({ id: adminId }));
      expect(result.error?.code).toBe('CONFLICT');
      expect(result.error?.message).toContain('自己');
      expect(source.auditLogs).toHaveLength(0);
    });

    it('rejects updates for a missing administrator', async () => {
      const source = superAdminSource();
      const result = await call(source, updateAdminEvent({ operationId: 'operation-update-admin-missing' }));
      expect(result.error?.code).toBe('NOT_FOUND');
    });

    it('allows demoting one super administrator while another remains', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, enabledAdmin({
        _id: targetAdminId,
        role: 'super_admin',
        status: 'enabled',
        identity: { kind: 'web', uid: 'web-user-1' }
      }));
      const result = await call(source, updateAdminEvent({ role: 'catalog_admin' }));
      expect(result.ok).toBe(true);
      expect(source.admins.get(targetAdminId)?.role).toBe('catalog_admin');
    });

    it('requires explicit production confirmation for updateAdmin', async () => {
      const source = superAdminSource();
      source.environmentKind = 'production';
      source.admins.set(targetAdminId, webTarget());
      const rejected = await call(
        source,
        updateAdminEvent({ operationId: 'operation-update-admin-prod-reject' }),
        context,
        { APP_ENV_KIND: 'production' }
      );
      expect(rejected.error?.code).toBe('FORBIDDEN');
      expect(source.auditLogs).toHaveLength(0);

      const accepted = await call(
        source,
        updateAdminEvent({
          operationId: 'operation-update-admin-prod-accept',
          confirmedProduction: true
        }),
        context,
        { APP_ENV_KIND: 'production' }
      );
      expect(accepted.ok).toBe(true);
      expect(source.auditLogs).toHaveLength(1);
    });

    it('rejects updateAdmin for a catalog administrator', async () => {
      const source = new MemoryAdminSource();
      const result = await call(source, updateAdminEvent({ operationId: 'operation-update-admin-denied' }));
      expect(result.error?.code).toBe('FORBIDDEN');
      expect(source.auditLogs).toHaveLength(0);
    });
  });

  describe('resetAdminPassword', () => {
    it('resets a web administrator password through the injected resetter', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, webTarget());
      const resetPassword = vi.fn(async (_uid: string, _password: string) => {});
      const result = await call(
        source,
        resetAdminPasswordEvent(),
        context,
        { APP_ENV_KIND: 'test' },
        undefined,
        resetPassword
      );
      expect(result.data).toEqual({ id: targetAdminId, role: 'catalog_admin', status: 'enabled' });
      expect(resetPassword).toHaveBeenCalledWith('web-user-1', 'NewPassw0rd!');
      const audit = [...source.auditLogs.values()][0];
      expect(audit).toMatchObject({
        action: 'resetAdminPassword',
        targetType: 'admin',
        targetId: targetAdminId
      });
      expect(audit.before).toEqual({ id: targetAdminId, role: 'catalog_admin', status: 'enabled' });
      expect(audit.after).toEqual({ id: targetAdminId, role: 'catalog_admin', status: 'enabled' });
    });

    it('rejects reset for a legacy administrator without a stored identity', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, enabledAdmin({ _id: targetAdminId }));
      const resetPassword = vi.fn(async () => {});
      const result = await call(
        source,
        resetAdminPasswordEvent(),
        context,
        { APP_ENV_KIND: 'test' },
        undefined,
        resetPassword
      );
      expect(result.error?.code).toBe('CONFLICT');
      expect(result.error?.message).toContain('不支持重置密码');
      expect(resetPassword).not.toHaveBeenCalled();
      expect(source.auditLogs).toHaveLength(0);
    });

    it('rejects reset for a mini program administrator', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, enabledAdmin({ _id: targetAdminId, identity: { kind: 'wx' } }));
      const resetPassword = vi.fn(async () => {});
      const result = await call(
        source,
        resetAdminPasswordEvent(),
        context,
        { APP_ENV_KIND: 'test' },
        undefined,
        resetPassword
      );
      expect(result.error?.code).toBe('CONFLICT');
      expect(resetPassword).not.toHaveBeenCalled();
    });

    it('rejects resetting your own password', async () => {
      const source = superAdminSource();
      const result = await call(
        source,
        resetAdminPasswordEvent({ id: adminId }),
        context,
        { APP_ENV_KIND: 'test' },
        undefined,
        vi.fn(async () => {})
      );
      expect(result.error?.code).toBe('CONFLICT');
      expect(result.error?.message).toContain('自己');
    });

    it('surfaces an unavailable password service without writing an audit', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, webTarget());
      const resetPassword = vi.fn(async () => {
        throw new CloudFunctionError('UNAVAILABLE', '密码重置服务未配置');
      });
      const result = await call(
        source,
        resetAdminPasswordEvent(),
        context,
        { APP_ENV_KIND: 'test' },
        undefined,
        resetPassword
      );
      expect(result.error?.code).toBe('UNAVAILABLE');
      expect(source.auditLogs).toHaveLength(0);
    });

    it('is idempotent for the same operation id and password', async () => {
      const source = superAdminSource();
      source.admins.set(targetAdminId, webTarget());
      const resetPassword = vi.fn(async () => {});
      const event = resetAdminPasswordEvent();
      const first = await call(source, event, context, { APP_ENV_KIND: 'test' }, undefined, resetPassword);
      const second = await call(source, event, context, { APP_ENV_KIND: 'test' }, undefined, resetPassword);
      expect(first.ok).toBe(true);
      expect(second.data).toEqual(first.data);
      expect(resetPassword).toHaveBeenCalledTimes(1);
      expect(source.auditLogs).toHaveLength(1);
    });

    it('rejects a password outside the 8-32 character range', async () => {
      const source = superAdminSource();
      const short = await call(source, resetAdminPasswordEvent({ password: 'short' }));
      const long = await call(source, resetAdminPasswordEvent({ password: 'x'.repeat(33) }));
      expect(short.error?.code).toBe('INVALID_ARGUMENT');
      expect(long.error?.code).toBe('INVALID_ARGUMENT');
    });

    it('requires explicit production confirmation for resetAdminPassword', async () => {
      const source = superAdminSource();
      source.environmentKind = 'production';
      source.admins.set(targetAdminId, webTarget());
      const resetPassword = vi.fn(async () => {});
      const result = await call(
        source,
        resetAdminPasswordEvent({ operationId: 'operation-reset-admin-prod-reject' }),
        context,
        { APP_ENV_KIND: 'production' },
        undefined,
        resetPassword
      );
      expect(result.error?.code).toBe('FORBIDDEN');
      expect(resetPassword).not.toHaveBeenCalled();
    });
  });
});

describe('admin catalog resolveImport', () => {
  it('classifies blogger rows as existing, conflict and new', async () => {
    const source = new MemoryAdminSource();
    source.bloggers.set('blogger-1', blogger({
      id: 'blogger-1',
      platformAccountId: '1781681364',
      name: '博主 A',
      followerCount: 522843,
      followerCountUpdatedAt: 1_785_381_021_392,
      revision: 7
    }));
    const result = await call(source, {
      action: 'resolveImport',
      type: 'blogger',
      rows: [
        { rowIndex: 0, platformAccountId: '1781681364', name: '博主 A' },
        { rowIndex: 1, platformAccountId: '1781681364', name: '改名博主' },
        { rowIndex: 2, platformAccountId: '9999999999', name: '新博主' }
      ]
    });
    expect(result.data).toEqual({
      type: 'blogger',
      results: [
        {
          rowIndex: 0,
          exists: true,
          nameMatches: true,
          id: 'blogger-1',
          revision: 7,
          name: '博主 A',
          followerCount: 522843
        },
        { rowIndex: 1, exists: false, nameMatches: false },
        { rowIndex: 2, exists: false, nameMatches: true }
      ]
    });
  });

  it('classifies store rows by exact name and cityName match', async () => {
    const source = new MemoryAdminSource();
    source.stores.set('store-1', store({ id: 'store-1', name: '门店 A', cityName: '西宁', revision: 3 }));
    const result = await call(source, {
      action: 'resolveImport',
      type: 'store',
      rows: [
        { rowIndex: 0, name: '门店 A', cityName: '西宁' },
        { rowIndex: 1, name: '门店 A', cityName: '兰州' },
        { rowIndex: 2, name: '新门店', cityName: '西宁' }
      ]
    });
    expect(result.data).toEqual({
      type: 'store',
      results: [
        { rowIndex: 0, exists: true, nameMatches: true, id: 'store-1', revision: 3, name: '门店 A' },
        { rowIndex: 1, exists: false, nameMatches: true },
        { rowIndex: 2, exists: false, nameMatches: true }
      ]
    });
  });

  it('rejects malformed resolveImport payloads', async () => {
    const source = new MemoryAdminSource();
    const badType = await call(source, { action: 'resolveImport', type: 'video', rows: [] });
    const badRow = await call(source, {
      action: 'resolveImport',
      type: 'blogger',
      rows: [{ rowIndex: 0, name: '缺少账号' }]
    });
    const tooManyRows = await call(source, {
      action: 'resolveImport',
      type: 'store',
      rows: Array.from({ length: 1001 }, (_, index) => ({ rowIndex: index, name: 'n', cityName: 'c' }))
    });
    expect(badType.error?.code).toBe('INVALID_ARGUMENT');
    expect(badRow.error?.code).toBe('INVALID_ARGUMENT');
    expect(tooManyRows.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('keeps resolveImport behind administrator authorization', async () => {
    const source = new MemoryAdminSource();
    source.admins.clear();
    const result = await call(source, {
      action: 'resolveImport',
      type: 'blogger',
      rows: [{ rowIndex: 0, platformAccountId: '1', name: 'a' }]
    });
    expect(result.error?.code).toBe('FORBIDDEN');
  });
});

describe('admin catalog web cloud entrypoint', () => {
  it('resolves a web account uid through the cloudbase node sdk', async () => {
    const webUid = 'web-user-entry';
    const webAdminId = createHash('sha256').update(`web:${webUid}`, 'utf8').digest('hex');
    cloudHarness.setDatabase(entrypointDatabase(webAdminId));
    cloudHarness.state.openId = '';
    tcbHarness.state.uid = webUid;
    process.env.APP_ENV_KIND = 'test';

    try {
      const result = await main({ action: 'getCapabilities' });
      expect(result.data).toMatchObject({ environmentKind: 'test', role: 'super_admin' });
    } finally {
      tcbHarness.state.uid = '';
    }
  });
});
