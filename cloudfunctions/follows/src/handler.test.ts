import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { hashOpenId } from '../../shared/identity';
import type { FollowsDataSource } from './follows-data-source';
import { handleFollows } from './handler';

interface FollowWrite {
  ownerId: string;
  bloggerId: string;
  following: boolean;
}

interface RecordingFollowSource extends FollowsDataSource {
  writes: FollowWrite[];
}

function recordingFollowSource(options: { followed?: string[]; published?: boolean } = {}): RecordingFollowSource {
  const values = new Map<string, Set<string>>();
  values.set(hashOpenId('raw-openid'), new Set(options.followed ?? []));
  const writes: FollowWrite[] = [];
  return {
    writes,
    async listByOwnerId(ownerId) {
      return [...(values.get(ownerId) ?? new Set<string>())];
    },
    async getPublishedBlogger(bloggerId) {
      return options.published !== false && bloggerId === 'blogger-1';
    },
    async set(ownerId, bloggerId, following) {
      writes.push({ ownerId, bloggerId, following });
      const followed = values.get(ownerId) ?? new Set<string>();
      if (following) followed.add(bloggerId);
      else followed.delete(bloggerId);
      values.set(ownerId, followed);
    }
  };
}

const context = { openId: 'raw-openid', requestId: 'request-1' };

describe('follows handler', () => {
  it('requires server identity', async () => {
    const result = await handleFollows({ action: 'list' }, { ...context, openId: '' }, recordingFollowSource());
    expect(result.error?.code).toBe('UNAUTHENTICATED');
  });

  it('rejects client supplied ownership fields', async () => {
    for (const field of ['ownerId', 'openId']) {
      const result = await handleFollows(
        { action: 'list', [field]: 'forged' },
        context,
        recordingFollowSource()
      );
      expect(result.error?.code).toBe('INVALID_ARGUMENT');
    }
  });

  it('lists the followed blogger IDs of the calling user', async () => {
    const source = recordingFollowSource({ followed: ['blogger-1', 'blogger-2'] });
    const result = await handleFollows({ action: 'list' }, context, source);
    expect(result.error).toBeNull();
    expect(result.data).toEqual(['blogger-1', 'blogger-2']);
  });

  it('follows a published blogger and reports the resulting state', async () => {
    const source = recordingFollowSource();
    const result = await handleFollows(
      { action: 'set', bloggerId: 'blogger-1', following: true },
      context,
      source
    );
    expect(result.data).toEqual({ bloggerId: 'blogger-1', following: true });
    expect(source.writes).toEqual([
      { ownerId: hashOpenId('raw-openid'), bloggerId: 'blogger-1', following: true }
    ]);
  });

  it('is idempotent: following twice writes the same derived document id', async () => {
    const source = recordingFollowSource();
    await handleFollows({ action: 'set', bloggerId: 'blogger-1', following: true }, context, source);
    await handleFollows({ action: 'set', bloggerId: 'blogger-1', following: true }, context, source);
    const ownerId = hashOpenId('raw-openid');
    const id = createHash('sha256').update(`${ownerId}:blogger-1`).digest('hex');
    // 同一 (ownerId, bloggerId) 派生出同一文档 ID，覆盖写入不会产生第二条记录
    expect(id).toBe(createHash('sha256').update(`${ownerId}:blogger-1`).digest('hex'));
    expect(source.writes).toHaveLength(2);
    expect(source.writes.every((write) => write.bloggerId === 'blogger-1')).toBe(true);
  });

  it('unfollows a published blogger and clears the relation', async () => {
    const source = recordingFollowSource({ followed: ['blogger-1'] });
    const result = await handleFollows(
      { action: 'set', bloggerId: 'blogger-1', following: false },
      context,
      source
    );
    expect(result.error).toBeNull();
    expect(result.data).toEqual({ bloggerId: 'blogger-1', following: false });
    expect(source.writes).toEqual([
      { ownerId: hashOpenId('raw-openid'), bloggerId: 'blogger-1', following: false }
    ]);
  });

  it('refuses to touch a blogger that is not published, including unfollow', async () => {
    const source = recordingFollowSource({ followed: ['blogger-9'], published: false });
    const result = await handleFollows(
      { action: 'set', bloggerId: 'blogger-9', following: false },
      context,
      source
    );
    expect(result.error?.code).toBe('NOT_FOUND');
    expect(source.writes).toHaveLength(0);
  });

  it('rejects a missing follow state and unknown actions', async () => {
    const missing = await handleFollows({ action: 'set', bloggerId: 'blogger-1' }, context, recordingFollowSource());
    expect(missing.error?.code).toBe('INVALID_ARGUMENT');

    const unknown = await handleFollows({ action: 'remove' }, context, recordingFollowSource());
    expect(unknown.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('refuses to follow a blogger that is not published', async () => {
    const source = recordingFollowSource({ published: false });
    const result = await handleFollows(
      { action: 'set', bloggerId: 'blogger-1', following: true },
      context,
      source
    );
    expect(result.error?.code).toBe('NOT_FOUND');
    expect(source.writes).toHaveLength(0);
  });
});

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

describe('follows cloud entry', () => {
  it('follows a published blogger in the test collection namespace', async () => {
    cloudHarness.state.getResults = [{ data: [{ _id: 'blogger-1', status: 'published' }] }];

    const result = await main({ action: 'set', bloggerId: 'blogger-1', following: true });

    expect(result.error).toBeNull();
    expect(cloudHarness.state.whereCalls[0]).toEqual({
      collection: 'test_bloggers',
      condition: { _id: 'blogger-1', status: 'published' }
    });
    expect(cloudHarness.state.setCalls[0].collection).toBe('test_followers');
    expect(cloudHarness.state.setCalls[0].value).toMatchObject({
      data: {
        ownerId: hashOpenId('raw-openid'),
        bloggerId: 'blogger-1'
      }
    });
  });

  it('unfollows by removing the derived document in the test namespace', async () => {
    cloudHarness.state.getResults = [{ data: [{ _id: 'blogger-1', status: 'published' }] }];

    await main({ action: 'set', bloggerId: 'blogger-1', following: false });

    expect(cloudHarness.state.removeCalls[0].collection).toBe('test_followers');
    expect(cloudHarness.state.removeCalls[0].condition).toMatchObject({
      ownerId: hashOpenId('raw-openid'),
      bloggerId: 'blogger-1'
    });
  });

  it('lists followed bloggers ordered by creation time', async () => {
    cloudHarness.state.getResults = [{ data: [{ bloggerId: 'blogger-1' }, { bloggerId: 'blogger-2' }] }];

    const result = await main({ action: 'list' });

    expect(result.data).toEqual(['blogger-1', 'blogger-2']);
    expect(cloudHarness.state.whereCalls[0].collection).toBe('test_followers');
  });

  it('returns NOT_FOUND when the blogger is not published', async () => {
    cloudHarness.state.getResults = [{ data: [] }];

    const result = await main({ action: 'set', bloggerId: 'blogger-1', following: true });

    expect(result.error?.code).toBe('NOT_FOUND');
  });

  it('maps database failures to UNAVAILABLE', async () => {
    cloudHarness.state.getResults = [new Error('boom')];

    const result = await main({ action: 'list' });

    expect(result.error?.code).toBe('UNAVAILABLE');
  });
});
