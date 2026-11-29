import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvironmentKind } from '../../shared/database-schema';
import { handleSeed, type SeedDataSource } from './handler';

function sourceWithEnvironment(kind: EnvironmentKind | null, failure?: Error) {
  const reads = { environment: 0 };
  const writes = { stores: 0, bloggers: 0 };
  const documents: { stores: unknown[]; bloggers: unknown[] } = { stores: [], bloggers: [] };
  const source: SeedDataSource = {
    async getEnvironmentKind() {
      reads.environment += 1;
      if (failure) throw failure;
      return kind;
    },
    async upsertStores(values) {
      writes.stores += 1;
      documents.stores.push(...values);
      return values.length;
    },
    async upsertBloggers(values) {
      writes.bloggers += 1;
      documents.bloggers.push(...values);
      return values.length;
    }
  };
  return { source, reads, writes, documents };
}

const cloudHarness = vi.hoisted(() => {
  type QueryResult = { data: unknown[] };
  const state = {
    openId: 'admin',
    getResults: [] as Array<QueryResult | unknown | Error>,
    setResults: [] as Array<unknown | Error>,
    whereCalls: [] as Array<{ collection: string; condition: Record<string, unknown> }>,
    limitCalls: [] as number[],
    setCalls: [] as Array<{ collection: string; id: string; value: unknown }>
  };

  const database = {
    collection(collection: string) {
      return {
        where(condition: Record<string, unknown>) {
          state.whereCalls.push({ collection, condition });
          return {
            limit(value: number) {
              state.limitCalls.push(value);
              return this;
            },
            async get() {
              const result = state.getResults.shift() ?? { data: [] };
              if (result instanceof Error) throw result;
              return result;
            }
          };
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
      getWXContext() { return { OPENID: state.openId }; }
    }
  };
});

vi.mock('wx-server-sdk', () => ({ default: cloudHarness.cloud }));

const { main } = await import('./index');

function environmentMeta(kind: EnvironmentKind): Record<string, unknown> {
  return { _id: 'environment', kind, schemaVersion: 3, updatedAt: 1_720_000_000_000 };
}

function setServerEnvironment(values: Record<string, string | undefined>): void {
  for (const key of ['ALLOW_SEED', 'ADMIN_OPENIDS', 'APP_ENV_KIND'] as const) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

beforeEach(() => {
  cloudHarness.state.openId = 'admin';
  cloudHarness.state.getResults = [];
  cloudHarness.state.setResults = [];
  cloudHarness.state.whereCalls = [];
  cloudHarness.state.limitCalls = [];
  cloudHarness.state.setCalls = [];
  setServerEnvironment({ ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'test' });
});

describe('seed handler', () => {
  it.each([{}, { ALLOW_SEED: 'false', ADMIN_OPENIDS: 'admin' }, { ALLOW_SEED: 'true', ADMIN_OPENIDS: '' }])('defaults to denied', async (environment) => {
    const { source, writes } = sourceWithEnvironment('test');

    const result = await handleSeed({ action: 'run' }, { openId: 'admin', requestId: 'r' }, source, environment);

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(writes).toEqual({ stores: 0, bloggers: 0 });
  });

  it.each([
    { configured: 'production', stored: 'production' },
    { configured: 'test', stored: 'production' },
    { configured: 'production', stored: 'test' }
  ] as const)('rejects seed outside a matched test environment', async ({ configured, stored }) => {
    const { source, writes } = sourceWithEnvironment(stored);

    const result = await handleSeed(
      { action: 'run' },
      { openId: 'admin', requestId: 'r' },
      source,
      { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: configured }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(writes).toEqual({ stores: 0, bloggers: 0 });
  });

  it.each([
    { label: 'disabled switch', openId: 'admin', environment: { ALLOW_SEED: 'false', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'test' } },
    { label: 'unlisted server identity', openId: 'other', environment: { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'test' } },
    { label: 'production configuration', openId: 'admin', environment: { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'production' } }
  ] as const)('rejects %s before reading environment metadata', async ({ openId, environment }) => {
    const { source, reads, writes } = sourceWithEnvironment('test', new Error('metadata should not be read'));

    const result = await handleSeed({ action: 'run' }, { openId, requestId: 'r' }, source, environment);

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(reads.environment).toBe(0);
    expect(writes).toEqual({ stores: 0, bloggers: 0 });
  });

  it('rejects missing environment metadata without writing', async () => {
    const { source, writes } = sourceWithEnvironment(null);

    const result = await handleSeed(
      { action: 'run' },
      { openId: 'admin', requestId: 'r' },
      source,
      { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'test' }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(writes).toEqual({ stores: 0, bloggers: 0 });
  });

  it('does not disguise an environment read failure as authorization success', async () => {
    const { source, writes } = sourceWithEnvironment('test', new Error('database unavailable'));

    const result = await handleSeed(
      { action: 'run' },
      { openId: 'admin', requestId: 'r' },
      source,
      { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'test' }
    );

    expect(result.error?.code).toBe('INTERNAL');
    expect(writes).toEqual({ stores: 0, bloggers: 0 });
  });

  it('uses only server controls and writes complete schema v3 seed documents repeatably', async () => {
    const { source, documents } = sourceWithEnvironment('test');
    const environment = { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'other, admin', APP_ENV_KIND: 'test' };
    const event = { action: 'run', openId: 'evil', ALLOW_SEED: 'false', ADMIN_OPENIDS: '', APP_ENV_KIND: 'production' };

    const first = await handleSeed(event, { openId: 'admin', requestId: '1' }, source, environment);
    const second = await handleSeed(event, { openId: 'admin', requestId: '2' }, source, environment);

    expect(first.data).toEqual({ storesUpserted: 2, bloggersUpserted: 4 });
    expect(second.data).toEqual(first.data);
    expect(documents.stores).toHaveLength(4);
    expect(documents.bloggers).toHaveLength(8);
    for (const document of [...documents.stores, ...documents.bloggers]) {
      expect(document).toMatchObject({ status: 'published', revision: 1 });
      expect(document).toHaveProperty('searchText', expect.any(String));
    }
    for (const document of documents.stores) {
      expect(document).toMatchObject({ coordinateSystem: 'gcj02', dataSource: 'local-seed' });
    }
  });

  it('reads exactly two environment candidates and upserts schema v3 documents without _id fields', async () => {
    cloudHarness.state.getResults = [{ data: [environmentMeta('test')] }];

    const result = await main({ action: 'run' });

    expect(result.data).toEqual({ storesUpserted: 2, bloggersUpserted: 4 });
    expect(cloudHarness.state.whereCalls).toEqual([{ collection: 'test_system_meta', condition: { _id: 'environment' } }]);
    expect(cloudHarness.state.limitCalls).toEqual([2]);
    expect(cloudHarness.state.setCalls).toHaveLength(6);
    for (const call of cloudHarness.state.setCalls) {
      expect(call.value).toHaveProperty('data');
      expect((call.value as { data: Record<string, unknown> }).data).not.toHaveProperty('_id');
      expect((call.value as { data: Record<string, unknown> }).data).toMatchObject({ status: 'published', revision: 1 });
      expect((call.value as { data: Record<string, unknown> }).data).toHaveProperty('searchText', expect.any(String));
    }
    expect(cloudHarness.state.setCalls.every((item) => item.collection.startsWith('test_'))).toBe(true);
    for (const call of cloudHarness.state.setCalls.filter((item) => item.collection === 'test_stores')) {
      expect((call.value as { data: Record<string, unknown> }).data).toMatchObject({ coordinateSystem: 'gcj02', dataSource: 'local-seed' });
    }
  });

  it.each([
    { label: 'empty metadata', result: { data: [] }, code: 'FORBIDDEN' },
    { label: 'duplicate metadata', result: { data: [environmentMeta('test'), environmentMeta('test')] }, code: 'UNAVAILABLE' },
    { label: 'malformed metadata response', result: {}, code: 'UNAVAILABLE' },
    { label: 'malformed metadata document', result: { data: [{ _id: 'environment', kind: 'test' }] }, code: 'UNAVAILABLE' },
    { label: 'metadata read failure', result: new Error('sdk error'), code: 'UNAVAILABLE' }
  ] as const)('maps %s to a safe result without writing', async ({ result, code }) => {
    cloudHarness.state.getResults = [result];

    const response = await main({ action: 'run' });

    expect(response.error?.code).toBe(code);
    expect(cloudHarness.state.whereCalls).toEqual([{ collection: 'test_system_meta', condition: { _id: 'environment' } }]);
    expect(cloudHarness.state.limitCalls).toEqual([2]);
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it.each([
    { label: 'production configuration', openId: 'admin', environment: { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'production' } },
    { label: 'disabled switch', openId: 'admin', environment: { ALLOW_SEED: 'false', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'test' } },
    { label: 'unlisted identity', openId: 'other', environment: { ALLOW_SEED: 'true', ADMIN_OPENIDS: 'admin', APP_ENV_KIND: 'test' } }
  ] as const)('does not call the database for main %s', async ({ openId, environment }) => {
    cloudHarness.state.openId = openId;
    setServerEnvironment(environment);

    const response = await main({ action: 'run' });

    expect(response.error?.code).toBe('FORBIDDEN');
    expect(cloudHarness.state.whereCalls).toEqual([]);
    expect(cloudHarness.state.limitCalls).toEqual([]);
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('uses the same fixed ids across repeated main calls', async () => {
    cloudHarness.state.getResults = [{ data: [environmentMeta('test')] }, { data: [environmentMeta('test')] }];

    await main({ action: 'run' });
    await main({ action: 'run' });

    expect(cloudHarness.state.setCalls).toHaveLength(12);
    expect(cloudHarness.state.setCalls.slice(0, 6).map((call) => `${call.collection}:${call.id}`))
      .toEqual(cloudHarness.state.setCalls.slice(6).map((call) => `${call.collection}:${call.id}`));
    expect(new Set(cloudHarness.state.setCalls.slice(0, 6).map((call) => `${call.collection}:${call.id}`))).toHaveLength(6);
  });

  it.each([
    { label: 'a rejected set', result: new Error('sdk error') },
    { label: 'a malformed set result', result: {} }
  ])('returns UNAVAILABLE and stops after %s', async ({ result }) => {
    cloudHarness.state.getResults = [{ data: [environmentMeta('test')] }];
    cloudHarness.state.setResults = [result];

    const response = await main({ action: 'run' });

    expect(response.error?.code).toBe('UNAVAILABLE');
    expect(cloudHarness.state.setCalls).toHaveLength(1);
  });
});
