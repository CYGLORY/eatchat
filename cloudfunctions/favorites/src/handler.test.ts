import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { FavoriteStatus } from '../../../miniprogram/models/favorite';
import { hashOpenId } from '../../shared/identity';
import type { FavoritesDataSource } from './favorites-data-source';
import { handleFavorites } from './handler';

interface FavoriteWrite {
  ownerId: string;
  storeId: string;
  favorite: boolean;
  status: FavoriteStatus;
}

interface RecordingFavoriteSource extends FavoritesDataSource {
  writes: FavoriteWrite[];
  legacyDeletes: Array<{ openId: string; storeId: string }>;
}

function recordingFavoriteSource(options: {
  hashed?: string[];
  legacy?: string[];
  published?: boolean;
} = {}): RecordingFavoriteSource {
  const values = new Map<string, Map<string, FavoriteStatus>>();
  const legacy = new Map<string, Map<string, FavoriteStatus>>();
  values.set(hashOpenId('raw-openid'), new Map((options.hashed ?? []).map((id) => [id, 'want' as FavoriteStatus])));
  legacy.set('raw-openid', new Map((options.legacy ?? []).map((id) => [id, 'want' as FavoriteStatus])));
  const writes: FavoriteWrite[] = [];
  const legacyDeletes: Array<{ openId: string; storeId: string }> = [];
  return {
    writes,
    legacyDeletes,
    async listByOwnerId(ownerId) {
      return [...(values.get(ownerId) ?? new Map<string, FavoriteStatus>())]
        .map(([storeId, status]) => ({ storeId, status }));
    },
    async listLegacyByOpenId(openId) {
      return [...(legacy.get(openId) ?? new Map<string, FavoriteStatus>())]
        .map(([storeId, status]) => ({ storeId, status }));
    },
    async getPublishedStore(storeId) {
      return options.published !== false && storeId === 'store-1';
    },
    async set(ownerId, storeId, favorite, status) {
      writes.push({ ownerId, storeId, favorite, status });
      const favorites = values.get(ownerId) ?? new Map<string, FavoriteStatus>();
      if (favorite) favorites.set(storeId, status);
      else favorites.delete(storeId);
      values.set(ownerId, favorites);
    },
    async setStatus(ownerId, storeId, status) {
      const favorites = values.get(ownerId) ?? new Map<string, FavoriteStatus>();
      favorites.set(storeId, status);
      values.set(ownerId, favorites);
    },
    async deleteLegacyByOpenId(openId, storeId) {
      legacyDeletes.push({ openId, storeId });
      legacy.get(openId)?.delete(storeId);
    }
  };
}

const cloudHarness = vi.hoisted(() => {
  type QueryResult = { data: unknown[] };
  const state = {
    getResults: [] as Array<QueryResult | Error>,
    setResults: [] as Array<unknown | Error>,
    removeResults: [] as Array<unknown | Error>,
    whereCalls: [] as Array<{ collection: string; condition: Record<string, unknown> }>,
    removeCalls: [] as Array<{ collection: string; condition: Record<string, unknown> }>,
    setCalls: [] as Array<{ collection: string; id: string; value: unknown }>
  };
  function query(collection: string, condition: Record<string, unknown>) {
    return {
      orderBy() { return this; },
      limit() { return this; },
      async get() {
        const result = state.getResults.shift() ?? { data: [] };
        if (result instanceof Error) throw result;
        return result;
      },
      async remove() {
        state.removeCalls.push({ collection, condition });
        const result = state.removeResults.shift() ?? {
          errMsg: 'collection.remove:ok',
          stats: { removed: 0 }
        };
        if (result instanceof Error) throw result;
        return result;
      }
    };
  }
  const database = {
    serverDate() { return { serverDate: true }; },
    collection(collection: string) {
      return {
        where(condition: Record<string, unknown>) {
          state.whereCalls.push({ collection, condition });
          return query(collection, condition);
        },
        doc(id: string) {
          return {
            async set(value: unknown) {
              state.setCalls.push({ collection, id, value });
              const result = state.setResults.shift() ?? {
                _id: id,
                errMsg: 'document.set:ok',
                stats: { updated: 0, created: 1 }
              };
              if (result instanceof Error) throw result;
              return result;
            }
          };
        }
      };
    }
  };
  return {
    state,
    cloud: {
      DYNAMIC_CURRENT_ENV: 'current',
      init() { return undefined; },
      database() { return database; },
      getWXContext() { return { OPENID: 'raw-openid' }; }
    }
  };
});

vi.mock('wx-server-sdk', () => ({ default: cloudHarness.cloud }));

const { main } = await import('./index');

beforeEach(() => {
  process.env.APP_ENV_KIND = 'test';
  cloudHarness.state.getResults = [];
  cloudHarness.state.setResults = [];
  cloudHarness.state.removeResults = [];
  cloudHarness.state.whereCalls = [];
  cloudHarness.state.removeCalls = [];
  cloudHarness.state.setCalls = [];
});

describe('favorites handler', () => {
  it('requires server identity', async () => {
    expect((await handleFavorites({ action: 'list' }, { requestId: 'r' }, recordingFavoriteSource())).error?.code).toBe('UNAUTHENTICATED');
  });

  it.each(['ownerId', 'openId'])('rejects client supplied ownership field %s', async (field) => {
    const result = await handleFavorites(
      { action: 'set', storeId: 'store-1', favorite: true, [field]: 'forged' },
      { openId: 'raw-openid', requestId: 'r' },
      recordingFavoriteSource()
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('rejects ownership injection before identity and never calls the data source', async () => {
    const source = recordingFavoriteSource();
    const dataSourceCalls = [
      vi.spyOn(source, 'listByOwnerId'),
      vi.spyOn(source, 'listLegacyByOpenId'),
      vi.spyOn(source, 'getPublishedStore'),
      vi.spyOn(source, 'set'),
      vi.spyOn(source, 'deleteLegacyByOpenId')
    ];
    const result = await handleFavorites(
      { action: 'list', ownerId: 'forged' },
      { requestId: 'r' },
      source
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    for (const call of dataSourceCalls) expect(call).not.toHaveBeenCalled();
  });

  it('never passes raw openId to new favorite writes', async () => {
    const source = recordingFavoriteSource();
    await handleFavorites(
      { action: 'set', storeId: 'store-1', favorite: true },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(source.writes[0]).toMatchObject({ ownerId: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(JSON.stringify(source.writes[0])).not.toContain('raw-openid');
    expect(source.legacyDeletes).toEqual([]);
  });

  it('merges legacy favorites without duplicating ids', async () => {
    const source = recordingFavoriteSource({ hashed: ['store-1'], legacy: ['store-1', 'store-2'] });
    expect((await handleFavorites(
      { action: 'list' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    )).data).toEqual([
      { storeId: 'store-1', status: 'want' },
      { storeId: 'store-2', status: 'want' }
    ]);
  });

  it('updates favorite status via setStatus', async () => {
    const source = recordingFavoriteSource({ hashed: ['store-1'] });
    const result = await handleFavorites(
      { action: 'setStatus', storeId: 'store-1', status: 'visited' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(result.data).toEqual({ storeId: 'store-1', status: 'visited' });
    expect((await handleFavorites(
      { action: 'list' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    )).data).toEqual([{ storeId: 'store-1', status: 'visited' }]);
  });

  it('rejects an invalid setStatus value', async () => {
    const result = await handleFavorites(
      { action: 'setStatus', storeId: 'store-1', status: 'nope' },
      { openId: 'raw-openid', requestId: 'r' },
      recordingFavoriteSource()
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('deletes only the current legacy favorite when unfavoriting', async () => {
    const source = recordingFavoriteSource({ hashed: ['store-1'], legacy: ['store-1'] });
    const result = await handleFavorites(
      { action: 'set', storeId: 'store-1', favorite: false },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(result.data).toEqual({ storeId: 'store-1', favorite: false, status: null });
    expect(source.legacyDeletes).toEqual([{ openId: 'raw-openid', storeId: 'store-1' }]);

    source.deleteLegacyByOpenId = async () => { throw new Error('database failed'); };
    expect((await handleFavorites(
      { action: 'set', storeId: 'store-1', favorite: false },
      { openId: 'raw-openid', requestId: 'r-2' },
      source
    )).error?.code).toBe('UNAVAILABLE');
  });

  it('requires a published store and preserves database failures', async () => {
    expect((await handleFavorites(
      { action: 'set', storeId: 'store-1', favorite: true },
      { openId: 'raw-openid', requestId: 'r' },
      recordingFavoriteSource({ published: false })
    )).error?.code).toBe('NOT_FOUND');
    const unavailable = recordingFavoriteSource();
    unavailable.getPublishedStore = async () => { throw new Error('database failed'); };
    expect((await handleFavorites(
      { action: 'set', storeId: 'store-1', favorite: true },
      { openId: 'raw-openid', requestId: 'r' },
      unavailable
    )).error?.code).toBe('UNAVAILABLE');
  });

  it('writes hashed documents and uses exact legacy deletion queries', async () => {
    cloudHarness.state.getResults = [{ data: [{ _id: 'store-1', status: 'published' }] }];
    await main({ action: 'set', storeId: 'store-1', favorite: true });
    const ownerId = hashOpenId('raw-openid');
    expect(cloudHarness.state.whereCalls).toEqual([{
      collection: 'test_stores',
      condition: { _id: 'store-1', status: 'published' }
    }]);
    expect(cloudHarness.state.setCalls).toEqual([{
      collection: 'test_favorites',
      id: createHash('sha256').update(`${ownerId}:store-1`).digest('hex'),
      value: { data: { ownerId, storeId: 'store-1', status: 'want', createdAt: { serverDate: true } } }
    }]);
    expect(JSON.stringify(cloudHarness.state.setCalls)).not.toContain('raw-openid');

    cloudHarness.state.getResults = [{ data: [{ _id: 'store-1', status: 'published' }] }];
    await main({ action: 'set', storeId: 'store-1', favorite: false });
    expect(cloudHarness.state.removeCalls).toEqual([
      {
        collection: 'test_favorites',
        condition: {
          _id: createHash('sha256').update(`${ownerId}:store-1`).digest('hex'),
          ownerId,
          storeId: 'store-1'
        }
      },
      {
        collection: 'test_favorites',
        condition: { openId: 'raw-openid', storeId: 'store-1' }
      }
    ]);
  });

  it('treats only an explicit empty store query as not found', async () => {
    cloudHarness.state.getResults = [{ data: [] }];
    expect((await main({ action: 'set', storeId: 'store-1', favorite: true })).error?.code).toBe('NOT_FOUND');
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it.each([
    [null],
    [{ _id: 'other-store', status: 'published' }],
    [{ _id: 'store-1', status: 'draft' }],
    ['malformed']
  ])('maps a malformed published-store hit to unavailable: %j', async (document) => {
    cloudHarness.state.getResults = [{ data: [document] }];
    const result = await main({ action: 'set', storeId: 'store-1', favorite: true });
    expect(result.error?.code).toBe('UNAVAILABLE');
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('maps multiple published-store query results to unavailable', async () => {
    cloudHarness.state.getResults = [{
      data: [
        { _id: 'store-1', status: 'published' },
        { _id: 'store-1', status: 'published' }
      ]
    }];
    expect((await main({ action: 'set', storeId: 'store-1', favorite: true })).error?.code).toBe('UNAVAILABLE');
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('maps malformed resolved write results to unavailable but accepts remove zero', async () => {
    cloudHarness.state.getResults = [{ data: [{ _id: 'store-1', status: 'published' }] }];
    cloudHarness.state.setResults = [{}];
    expect((await main({ action: 'set', storeId: 'store-1', favorite: true })).error?.code).toBe('UNAVAILABLE');

    cloudHarness.state.getResults = [{ data: [{ _id: 'store-1', status: 'published' }] }];
    cloudHarness.state.removeResults = [
      { errMsg: 'collection.remove:ok', stats: { removed: 0 } },
      { errMsg: 'collection.remove:ok', stats: { removed: 0 } }
    ];
    expect((await main({ action: 'set', storeId: 'store-1', favorite: false })).error).toBeNull();

    cloudHarness.state.getResults = [{ data: [{ _id: 'store-1', status: 'published' }] }];
    cloudHarness.state.removeResults = [{}];
    expect((await main({ action: 'set', storeId: 'store-1', favorite: false })).error?.code).toBe('UNAVAILABLE');

    cloudHarness.state.getResults = [{ data: [{ _id: 'store-1', status: 'published' }] }];
    cloudHarness.state.removeResults = [
      { errMsg: 'collection.remove:ok', stats: { removed: 0 } },
      {}
    ];
    expect((await main({ action: 'set', storeId: 'store-1', favorite: false })).error?.code).toBe('UNAVAILABLE');
  });

  it('queries hashed then legacy favorites with exact ownership conditions', async () => {
    const ownerId = hashOpenId('raw-openid');
    cloudHarness.state.getResults = [
      { data: [{ storeId: 'store-1' }] },
      { data: [{ storeId: 'store-1' }, { storeId: 'store-2' }] }
    ];
    expect((await main({ action: 'list' })).data).toEqual([
      { storeId: 'store-1', status: 'want' },
      { storeId: 'store-2', status: 'want' }
    ]);
    expect(cloudHarness.state.whereCalls).toEqual([
      { collection: 'test_favorites', condition: { ownerId } },
      { collection: 'test_favorites', condition: { openId: 'raw-openid' } }
    ]);
  });

  it('rejects ownership injection before making SDK calls', async () => {
    expect((await main({ action: 'list', openId: 'forged' })).error?.code).toBe('INVALID_ARGUMENT');
    expect(cloudHarness.state.whereCalls).toEqual([]);
    expect(cloudHarness.state.setCalls).toEqual([]);
    expect(cloudHarness.state.removeCalls).toEqual([]);
  });

  it('maps database failures to unavailable instead of empty favorites', async () => {
    cloudHarness.state.getResults = [new Error('database failed')];
    expect((await main({ action: 'list' })).error?.code).toBe('UNAVAILABLE');
  });
});
